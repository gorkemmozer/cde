// Klasör aboneliği bildirimleri (dilim 2.10b, ADR 0021). Dosya yüklenince (yeni dosya ya da sürüm) ve
// kopyalanınca klasöre ve "alt klasörleriyle" abone olunan üst klasörlere abone olanlara bildirim.
import {
  canFolder,
  FILE_NOTIFICATION_KIND,
  FILE_NOTIFICATION_MAX_NAMES,
  FILE_NOTIFICATION_WINDOW_MS,
  fileNotificationDataSchema,
  type FileNotificationData,
  type Subject,
} from '@cde/shared';
import type { Prisma } from '@cde/db';
import { projectFolderLevels } from '../access/access.js';
import { displayName } from '../access/principals.js';
import { emailFields, emailModes } from '../notifications/settings.js';

type Tx = Prisma.TransactionClient;

/** Klasör ve üstleri (kendisi ilk) */
export async function folderChain(tx: Tx, folderId: string) {
  const chain: { id: string; name: string; parentId: string | null }[] = [];
  let id: string | null = folderId;
  for (let depth = 0; id && depth < 100; depth++) {
    const f: { id: string; name: string; parentId: string | null } | null =
      await tx.folder.findUnique({
        where: { id },
        select: { id: true, name: true, parentId: true },
      });
    if (!f) break;
    chain.push(f);
    id = f.parentId;
  }
  return chain;
}

/**
 * Aboneleri bilgilendirir. Alıcı: klasöre ya da (alt klasörleriyle) üst klasörüne abone, hâlâ üye
 * ve dosyayı görebilen (klasörde en az Görüntüle, çöpte değil); işlemi yapan hariç. Aynı kişinin
 * aynı klasöre kısa sürede eklediği dosyalar tek bildirimde birleşir (toplu yükleme). E-postası
 * kuyruklanacak yeni bildirimlerin kimlikleri döner.
 */
export async function notifyFolderSubscribers(
  tx: Tx,
  input: {
    projectId: string;
    folderId: string;
    actorId: string;
    file: { documentId: string; name: string; versionNumber: number };
  },
): Promise<string[]> {
  const chain = await folderChain(tx, input.folderId);
  const [folder, ...ancestors] = chain;
  if (!folder) return [];
  const subs = await tx.folderSubscription.findMany({
    where: {
      userId: { not: input.actorId },
      OR: [
        { folderId: folder.id },
        { folderId: { in: ancestors.map((a) => a.id) }, includeSubfolders: true },
      ],
    },
    select: { userId: true },
  });
  const userIds = [...new Set(subs.map((s) => s.userId))];
  if (!userIds.length) return [];

  const members = await tx.projectMember.findMany({
    where: { projectId: input.projectId, userId: { in: userIds }, project: { archivedAt: null } },
    select: { userId: true, isAdmin: true, companyId: true, roles: { select: { roleId: true } } },
  });
  const recipients: string[] = [];
  for (const m of members) {
    const subject: Subject = {
      userId: m.userId,
      isAdmin: m.isAdmin,
      companyId: m.companyId,
      roleIds: m.roles.map((r) => r.roleId),
    };
    const access = await projectFolderLevels(tx, input.projectId, subject);
    if (access.hidden.has(folder.id)) continue;
    if (canFolder(access.levels.get(folder.id), 'document.read')) recipients.push(m.userId);
  }
  if (!recipients.length) return [];

  const [actor, project] = await Promise.all([
    tx.user.findUniqueOrThrow({
      where: { id: input.actorId },
      select: { name: true, username: true },
    }),
    tx.project.findUniqueOrThrow({ where: { id: input.projectId }, select: { name: true } }),
  ]);
  const modes = await emailModes(tx, input.projectId, recipients, 'files');
  const since = new Date(Date.now() - FILE_NOTIFICATION_WINDOW_MS);
  const created: string[] = [];
  for (const userId of recipients) {
    const open = await tx.notification.findFirst({
      where: {
        userId,
        kind: FILE_NOTIFICATION_KIND,
        readAt: null,
        emailedAt: null,
        createdAt: { gte: since },
        AND: [
          { data: { path: ['folderId'], equals: folder.id } },
          { data: { path: ['actorId'], equals: input.actorId } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (open) {
      // Eşzamanlı yüklemeler aynı bildirime yazar: satır kilitlenir, güncel veri okunur
      await tx.$queryRaw`SELECT 1 FROM notifications WHERE id = ${open.id}::uuid FOR UPDATE`;
      const row = await tx.notification.findUniqueOrThrow({ where: { id: open.id } });
      const data = fileNotificationDataSchema.safeParse(row.data);
      if (data.success && row.readAt === null && row.emailedAt === null) {
        const merged: FileNotificationData = {
          ...data.data,
          count: data.data.count + 1,
          files:
            data.data.files.length < FILE_NOTIFICATION_MAX_NAMES
              ? [...data.data.files, input.file]
              : data.data.files,
        };
        await tx.notification.update({ where: { id: row.id }, data: { data: merged } });
        continue;
      }
    }
    const data: FileNotificationData = {
      projectName: project.name,
      actorId: input.actorId,
      actorName: displayName(actor),
      folderId: folder.id,
      folderName: folder.name,
      count: 1,
      files: [input.file],
    };
    const n = await tx.notification.create({
      data: {
        userId,
        projectId: input.projectId,
        kind: FILE_NOTIFICATION_KIND,
        data,
        // Abonelik e-posta içindir (Forma); kişi kapatabilir ya da günlük özete alabilir (2.11b)
        ...emailFields(modes.get(userId)),
      },
      select: { id: true, emailPending: true, emailDigest: true },
    });
    if (n.emailPending && !n.emailDigest) created.push(n.id);
  }
  return created;
}
