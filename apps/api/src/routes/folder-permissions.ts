import {
  atLeast,
  FOLDER_LEVEL_LABELS,
  folderPermissionsSchema,
  permissionReportSchema,
  principalTypeSchema,
  setFolderPermissionSchema,
  type FolderPermissions,
} from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '@cde/db';
import { getActor, requireFolderAccess, requireProjectAccess } from '../access/access.js';
import { audit } from '../access/audit.js';
import { assertPrincipal, displayName, principalNames } from '../access/principals.js';
import { HttpError, notFound } from '../http/errors.js';
import { inheritedLevel, panelRows, permissionMatrix } from '../permissions/panel.js';
import type { UserStore } from './me.js';

type Db = PrismaClient | Prisma.TransactionClient;
const entrySelect = {
  folderId: true,
  principalType: true,
  principalId: true,
  level: true,
} as const;
/** Klasörün yetki paneli: zincirdeki girdiler + hedef adları */
async function loadPanel(
  db: Db,
  projectId: string,
  path: { id: string; name: string }[],
): Promise<FolderPermissions> {
  const entries = await db.folderPermission.findMany({
    where: { folderId: { in: path.map((f) => f.id) } },
    select: entrySelect,
  });
  const nameOf = await principalNames(db, projectId, entries);
  const folder = path.at(-1);
  if (!folder) throw notFound('Folder');
  return { folder, rows: panelRows(path, entries, nameOf) };
}

const folderParams = z.object({ folderId: z.uuid() });
const entryParams = z.object({
  folderId: z.uuid(),
  principalType: principalTypeSchema,
  principalId: z.string().min(1).max(64),
});

export function folderPermissionRoutes(db: PrismaClient, users: UserStore) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.get(
      '/folders/:folderId/permissions',
      { schema: { params: folderParams, response: { 200: folderPermissionsSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const access = await requireFolderAccess(
          db,
          actor,
          request.params.folderId,
          'folder.manage',
        );
        return loadPanel(db, access.folder.projectId, access.path);
      },
    );

    r.put(
      '/folders/:folderId/permissions',
      {
        schema: {
          params: folderParams,
          body: setFolderPermissionSchema,
          response: { 200: folderPermissionsSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { folderId } = request.params;
        const { principalType, principalId, level } = request.body;
        const access = await requireFolderAccess(db, actor, folderId, 'folder.manage');
        const { projectId } = access.folder;
        return db.$transaction(async (tx) => {
          await assertPrincipal(tx, projectId, principalType, principalId);
          // ADR 0010 §3: alt klasörde devralınandan düşük seviye verilemez
          const ancestors = access.path.slice(0, -1).map((f) => f.id);
          const inherited = inheritedLevel(
            ancestors,
            await tx.folderPermission.findMany({
              where: { folderId: { in: ancestors }, principalType, principalId },
              select: entrySelect,
            }),
            principalType,
            principalId,
          );
          if (!atLeast(level, inherited)) {
            throw new HttpError(
              400,
              'below_inherited',
              `"${FOLDER_LEVEL_LABELS[inherited]}" is inherited from the parent folder; a lower level cannot be given`,
            );
          }
          await tx.folderPermission.upsert({
            where: { folderId_principalType_principalId: { folderId, principalType, principalId } },
            create: { folderId, principalType, principalId, level },
            update: { level },
          });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'folder.permission.set',
            entityType: 'folder',
            entityId: folderId,
            data: { principalType, principalId, level },
          });
          return loadPanel(tx, projectId, access.path);
        });
      },
    );

    r.delete(
      '/folders/:folderId/permissions/:principalType/:principalId',
      { schema: { params: entryParams, response: { 200: folderPermissionsSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const { folderId, principalType, principalId } = request.params;
        const access = await requireFolderAccess(db, actor, folderId, 'folder.manage');
        const { projectId } = access.folder;
        return db.$transaction(async (tx) => {
          const { count } = await tx.folderPermission.deleteMany({
            where: { folderId, principalType, principalId },
          });
          if (count === 0) throw notFound('Permission');
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'folder.permission.remove',
            entityType: 'folder',
            entityId: folderId,
            data: { principalType, principalId },
          });
          return loadPanel(tx, projectId, access.path);
        });
      },
    );

    r.get(
      '/projects/:projectId/permission-report',
      {
        schema: {
          params: z.object({ projectId: z.uuid() }),
          response: { 200: permissionReportSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        await requireProjectAccess(db, actor, projectId, 'member.manage');
        const [folders, entries, members] = await Promise.all([
          db.folder.findMany({
            where: { projectId },
            select: { id: true, parentId: true, name: true },
          }),
          db.folderPermission.findMany({ where: { folder: { projectId } }, select: entrySelect }),
          db.projectMember.findMany({
            where: { projectId },
            select: {
              isAdmin: true,
              companyId: true,
              company: { select: { name: true } },
              roles: { select: { roleId: true } },
              user: { select: { id: true, name: true, username: true } },
            },
          }),
        ]);
        return permissionMatrix(
          folders,
          entries,
          members.map((m) => ({
            userId: m.user.id,
            name: displayName(m.user),
            isAdmin: m.isAdmin,
            companyId: m.companyId,
            company: m.company?.name ?? null,
            roleIds: m.roles.map((x) => x.roleId),
          })),
        );
      },
    );
  };
}
