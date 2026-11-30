import { can, effectiveFolderRole, type ProjectAction, type ProjectRole } from '@cde/shared';
import type { FastifyRequest } from 'fastify';
import type { PrismaClient } from '../generated/prisma/client.js';
import { requireUser } from '../auth/auth.js';
import type { UserStore } from '../routes/me.js';
import { forbidden, notFound } from '../http/errors.js';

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

/**
 * Projede işlem yetkisini doğrular. Üye olmayan için 404 (projenin varlığı sızmaz),
 * üye ama yetkisiz için 403.
 */
export async function requireProjectAccess(
  db: PrismaClient,
  actor: Actor,
  projectId: string,
  action: ProjectAction,
): Promise<{ role: ProjectRole }> {
  const member = await db.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId: actor.id } },
    select: { role: true, project: { select: { archivedAt: true } } },
  });
  if (!member || member.project.archivedAt) throw notFound('Proje');
  if (!can(member.role, action)) throw forbidden();
  return { role: member.role };
}

export interface FolderAccess {
  folder: { id: string; projectId: string; parentId: string | null; name: string; createdAt: Date };
  /** Kökten bu klasöre (dahil) */
  path: { id: string; name: string }[];
  role: ProjectRole;
}

/** Klasörde işlem yetkisini doğrular; etkin rol = proje rolü + zincirdeki klasör yetkileri. */
export async function requireFolderAccess(
  db: PrismaClient,
  actor: Actor,
  folderId: string,
  action: ProjectAction,
): Promise<FolderAccess> {
  const folder = await db.folder.findUnique({ where: { id: folderId } });
  if (!folder) throw notFound('Klasör');

  const member = await db.projectMember.findUnique({
    where: { projectId_userId: { projectId: folder.projectId, userId: actor.id } },
    select: { role: true, project: { select: { archivedAt: true } } },
  });
  if (!member || member.project.archivedAt) throw notFound('Klasör');

  // Kök klasöre kadar yürü (derinlik küçük; gerekirse özyinelemeli sorguya çevrilir)
  const chain = [folder];
  for (let cur = folder; cur.parentId;) {
    const parent = await db.folder.findUniqueOrThrow({ where: { id: cur.parentId } });
    chain.push(parent);
    cur = parent;
  }
  const grants = await db.folderGrant.findMany({
    where: { userId: actor.id, folderId: { in: chain.map((f) => f.id) } },
    select: { role: true },
  });
  const role = effectiveFolderRole(
    member.role,
    grants.map((g) => g.role),
  );
  if (!role || !can(role, action)) throw forbidden();

  return {
    folder,
    path: chain.reverse().map((f) => ({ id: f.id, name: f.name })),
    role,
  };
}
