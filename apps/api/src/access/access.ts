import {
  canFolder,
  canProject,
  type FolderAction,
  type FolderLevel,
  type ProjectAction,
  type Subject,
} from '@cde/shared';
import { memberSubject, projectFolderLevels, type ProjectFolderLevels } from '@cde/access';
import type { FastifyRequest } from 'fastify';
import type { PrismaClient } from '@cde/db';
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
const loadSubject = (db: PrismaClient, actor: Actor, projectId: string): Promise<Subject | null> =>
  memberSubject(db, projectId, actor.id);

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
  if (!subject) throw notFound('Project');
  if (!canProject(subject, action)) throw forbidden();
  return subject;
}

// Klasör seviyeleri ortak pakette (API ve worker, 2.12 bulgu 7)
export { projectFolderLevels, type ProjectFolderLevels };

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
  if (!folder) throw notFound('Folder');
  const subject = await loadSubject(db, actor, folder.projectId);
  if (!subject) throw notFound('Folder');

  const access = await projectFolderLevels(db, folder.projectId, subject);
  const level = access.levels.get(folder.id) ?? 'none';
  if (opts.deleted) {
    const parentVisible = !!folder.parentId && access.traversable.has(folder.parentId);
    if (!folder.deletedAt || !parentVisible || level === 'none') throw notFound('Folder');
    if (!canFolder(level, action)) throw forbidden();
  } else {
    if (!access.traversable.has(folder.id)) throw notFound('Folder');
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
      if (err instanceof HttpError && err.statusCode === 403) throw notFound('File');
      throw err;
    },
  );
  if (!canFolder(access.level, action)) throw forbidden();
  return access;
}
