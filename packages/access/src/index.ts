// Sunucu tarafı yetki hesapları (API ve worker ortak): üye öznesi, klasör seviyeleri, kayıt durumu
// ve bildirimin gönderim anında hâlâ alıcıya açık olup olmadığı (2.12 bulgu 7). Kurallar
// `@cde/shared`'dadır; burada yalnızca veritabanından okunup onlara verilir.
import type { Prisma, PrismaClient } from '@cde/db';
import {
  canFolder,
  canViewRecord,
  FILE_NOTIFICATION_KIND,
  folderLevels,
  toolLevel,
  type FolderLevel,
  type IssueLevel,
  type Participant,
  type RecordState,
  type Subject,
} from '@cde/shared';

export type Db = PrismaClient | Prisma.TransactionClient;

/** Üyeliği yetki hesabının öznesine çevirir; üye değilse veya proje arşivliyse null. */
export async function memberSubject(
  db: Db,
  projectId: string,
  userId: string,
): Promise<Subject | null> {
  const member = await db.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
    select: {
      isAdmin: true,
      companyId: true,
      roles: { select: { roleId: true } },
      project: { select: { archivedAt: true } },
    },
  });
  if (!member || member.project.archivedAt) return null;
  return {
    isAdmin: member.isAdmin,
    userId,
    companyId: member.companyId,
    roleIds: member.roles.map((r) => r.roleId),
  };
}

export interface ProjectFolderLevels {
  /** Her klasörün etkin seviyesi */
  levels: Map<string, FolderLevel>;
  /**
   * Gezilebilir klasörler: seviyesi `none`'dan yüksek olanlar ve böyle bir alt klasöre giden
   * yoldaki üst klasörler (adı görünür, içeriği görünmez – ADR 0010 §2).
   */
  traversable: Set<string>;
  /** Çöp kutusundaki klasörler ve altları (ADR 0011): görünmez, yalnızca geri yüklemede bakılır */
  hidden: Set<string>;
}

/** Projenin tüm klasörleri ve özneye uygulanan yetki girdileri iki sorguda okunur. */
export async function projectFolderLevels(
  db: Db,
  projectId: string,
  subject: Subject,
): Promise<ProjectFolderLevels> {
  const [folders, entries] = await Promise.all([
    db.folder.findMany({
      where: { projectId },
      select: { id: true, parentId: true, deletedAt: true },
    }),
    subject.isAdmin
      ? Promise.resolve([])
      : db.folderPermission.findMany({
          where: {
            folder: { projectId },
            OR: [
              { principalType: 'all' },
              { principalType: 'member', principalId: subject.userId },
              { principalType: 'role', principalId: { in: [...subject.roleIds] } },
              ...(subject.companyId
                ? [{ principalType: 'company' as const, principalId: subject.companyId }]
                : []),
            ],
          },
          select: { folderId: true, principalType: true, principalId: true, level: true },
        }),
  ]);
  const levels = folderLevels(folders, entries, subject);
  const parentOf = new Map(folders.map((f) => [f.id, f.parentId]));
  const deleted = new Set(folders.filter((f) => f.deletedAt).map((f) => f.id));
  const hidden = new Set<string>();
  for (const f of folders) {
    const seen = new Set<string>();
    for (
      let cur: string | null | undefined = f.id;
      cur && !seen.has(cur);
      cur = parentOf.get(cur)
    ) {
      seen.add(cur);
      if (deleted.has(cur)) {
        hidden.add(f.id);
        break;
      }
    }
  }
  const traversable = new Set<string>();
  for (const [id, level] of levels) {
    if (level === 'none' || hidden.has(id)) continue;
    for (
      let cur: string | null | undefined = id;
      cur && !traversable.has(cur);
      cur = parentOf.get(cur)
    ) {
      traversable.add(cur);
    }
  }
  return { levels, traversable, hidden };
}

/** Kayıt satırından yetki kuralları için durum */
export function recordState(r: {
  createdById: string;
  publishedAt: Date | null;
  deletedAt: Date | null;
  participants: { kind: Participant['kind']; principalType: string; principalId: string }[];
}): RecordState {
  return {
    createdById: r.createdById,
    published: r.publishedAt !== null,
    deleted: r.deletedAt !== null,
    participants: r.participants.filter(
      (p): p is Participant => p.principalType !== 'all',
    ) as Participant[],
  };
}

/** Kişi kayıtta oluşturan ya da (kendisi, rolü, şirketi üzerinden) katılımcı mı */
export function involvedIn(state: RecordState, s: Subject) {
  return (
    s.userId === state.createdById ||
    state.participants.some(
      (p) =>
        (p.principalType === 'member' && p.principalId === s.userId) ||
        (p.principalType === 'role' && s.roleIds.includes(p.principalId)) ||
        (p.principalType === 'company' && p.principalId === s.companyId),
    )
  );
}

/**
 * Bildirimin içeriği (kayıt başlığı, dosya adları) gönderim anında alıcıya hâlâ açık mı: projede
 * üye ve proje arşivli değil; kayıt bildiriminde kayıt yayımlanmış, silinmemiş, kişi hâlâ ilgili ve
 * görebiliyor; dosya bildiriminde klasör hâlâ okunabiliyor. E-posta gecikmeli (dosya 60 sn, günlük
 * özet 24 saate kadar) gittiği için yazılırken yapılan denetim yetmez.
 */
export async function canStillReceive(
  db: Db,
  n: {
    userId: string;
    projectId: string | null;
    recordId: string | null;
    kind: string;
    data: unknown;
  },
): Promise<boolean> {
  if (!n.projectId) return true;
  const subject = await memberSubject(db, n.projectId, n.userId);
  if (!subject) return false;
  if (n.recordId) {
    const record = await db.record.findUnique({
      where: { id: n.recordId },
      include: { participants: true },
    });
    if (!record || record.projectId !== n.projectId) return false;
    const state = recordState(record);
    if (!state.published || state.deleted || !involvedIn(state, subject)) return false;
    const entries = await db.toolPermission.findMany({
      where: { projectId: record.projectId, tool: record.tool },
      select: { principalType: true, principalId: true, level: true },
    });
    return canViewRecord(toolLevel(record.tool, entries, subject) as IssueLevel, state, subject);
  }
  if (n.kind === FILE_NOTIFICATION_KIND) {
    const folderId = (n.data as { folderId?: unknown } | null)?.folderId;
    if (typeof folderId !== 'string') return false;
    const access = await projectFolderLevels(db, n.projectId, subject);
    return !access.hidden.has(folderId) && canFolder(access.levels.get(folderId), 'document.read');
  }
  return true;
}
