import {
  canFolder,
  canProject,
  folderLevels,
  type FolderAction,
  type FolderLevel,
  type ProjectAction,
  type Subject,
} from '@cde/shared';
import type { FastifyRequest } from 'fastify';
import type { Prisma, PrismaClient } from '@cde/db';
import { requireUser } from '../auth/auth.js';
import type { UserStore } from '../routes/me.js';
import { forbidden, HttpError, notFound } from '../http/errors.js';

export interface Actor {
  id: string;
  roles: string[];
}

const actorCache = new WeakMap<FastifyRequest, Promise<Actor>>();

/** İsteği yapan kullanıcının uygulama kaydı (yoksa oluşturulur); istek başına bir kez. */
export function getActor(request: FastifyRequest, users: UserStore): Promise<Actor> {
  let actor = actorCache.get(request);
  if (!actor) {
    const auth = requireUser(request.user);
    actor = users.upsertFromAuth(auth).then((u) => ({ id: u.id, roles: auth.roles }));
    actorCache.set(request, actor);
  }
  return actor;
}

/** Üyeliği yetki hesabının öznesine çevirir; üye değilse veya proje arşivliyse null. */
async function loadSubject(
  db: PrismaClient,
  actor: Actor,
  projectId: string,
): Promise<Subject | null> {
  const member = await db.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId: actor.id } },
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
    userId: actor.id,
    companyId: member.companyId,
    roleIds: member.roles.map((r) => r.roleId),
  };
}

/**
 * Projede işlem yetkisini doğrular (ADR 0010). Üye olmayan için 404 (projenin varlığı sızmaz),
 * üye ama yetkisiz için 403.
 */
export async function requireProjectAccess(
  db: PrismaClient,
  actor: Actor,
  projectId: string,
  action: ProjectAction,
): Promise<Subject> {
  const subject = await loadSubject(db, actor, projectId);
  if (!subject) throw notFound('Proje');
  if (!canProject(subject, action)) throw forbidden();
  return subject;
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
  db: PrismaClient | Prisma.TransactionClient,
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

export interface FolderAccess extends ProjectFolderLevels {
  folder: { id: string; projectId: string; parentId: string | null; name: string; createdAt: Date };
  /** Kökten bu klasöre (dahil) */
  path: { id: string; name: string }[];
  /** Bu klasördeki etkin seviye */
  level: FolderLevel;
  subject: Subject;
}

/**
 * Klasörde işlem yetkisini doğrular. Görünmeyen klasör 404 (varlığı sızmaz); görünen ama seviyesi
 * yetmeyen 403. `folder.read` gezilebilir (yolda kalan) klasörde de geçer; içerik ayrıca süzülür.
 */
export async function requireFolderAccess(
  db: PrismaClient,
  actor: Actor,
  folderId: string,
  action: FolderAction,
  /** Geri yükleme: klasörün kendisi silinmiş olabilir, üstü görünür olmalı */
  opts: { deleted?: boolean } = {},
): Promise<FolderAccess> {
  const folder = await db.folder.findUnique({ where: { id: folderId } });
  if (!folder) throw notFound('Klasör');
  const subject = await loadSubject(db, actor, folder.projectId);
  if (!subject) throw notFound('Klasör');

  const access = await projectFolderLevels(db, folder.projectId, subject);
  const level = access.levels.get(folder.id) ?? 'none';
  if (opts.deleted) {
    const parentVisible = !!folder.parentId && access.traversable.has(folder.parentId);
    if (!folder.deletedAt || !parentVisible || level === 'none') throw notFound('Klasör');
    if (!canFolder(level, action)) throw forbidden();
  } else {
    if (!access.traversable.has(folder.id)) throw notFound('Klasör');
    if (!(action === 'folder.read' || canFolder(level, action))) throw forbidden();
  }

  // Yol: kökten bu klasöre; klasörler zaten bellekte değil, yalnızca zincir okunur
  const chain = [folder];
  for (let cur = folder; cur.parentId;) {
    const parent = await db.folder.findUniqueOrThrow({ where: { id: cur.parentId } });
    chain.push(parent);
    cur = parent;
  }
  return {
    ...access,
    folder,
    path: chain.reverse().map((f) => ({ id: f.id, name: f.name })),
    level,
    subject,
  };
}

/**
 * Bir dosyanın klasöründe işlem yetkisi (dilim 1.8a). Önce dosyayı görebilmeli: klasör
 * görünmüyorsa veya yalnızca yolda kalıyorsa (seviye `none`) 404 — dosyanın varlığı sızmaz.
 * Dosyayı görüp seviyesi işleme yetmeyene 403.
 */
export async function requireDocumentAccess(
  db: PrismaClient,
  actor: Actor,
  folderId: string,
  action: FolderAction = 'document.read',
): Promise<FolderAccess> {
  const access = await requireFolderAccess(db, actor, folderId, 'document.read').catch(
    (err: unknown) => {
      if (err instanceof HttpError && err.statusCode === 403) throw notFound('Dosya');
      throw err;
    },
  );
  if (!canFolder(access.level, action)) throw forbidden();
  return access;
}
