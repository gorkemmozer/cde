import {
  ALL_MEMBERS,
  atLeast,
  FOLDER_LEVEL_LABELS,
  folderPermissionsSchema,
  permissionReportSchema,
  principalTypeSchema,
  setFolderPermissionSchema,
  type FolderPermissions,
  type PrincipalType,
} from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '@cde/db';
import { getActor, requireFolderAccess, requireProjectAccess } from '../access/access.js';
import { audit } from '../access/audit.js';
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
const displayName = (u: { name: string | null; username: string }) => u.name ?? u.username;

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
  const ids = (t: PrincipalType) =>
    entries.filter((e) => e.principalType === t).map((e) => e.principalId);
  const [members, roles, companies] = await Promise.all([
    db.projectMember.findMany({
      where: { projectId, userId: { in: ids('member') } },
      select: { user: { select: { id: true, name: true, username: true } } },
    }),
    db.role.findMany({ where: { id: { in: ids('role') } }, select: { id: true, name: true } }),
    db.company.findMany({
      where: { id: { in: ids('company') } },
      select: { id: true, name: true },
    }),
  ]);
  const names = new Map<string, string>([
    [`all:${ALL_MEMBERS}`, 'Tüm üyeler'],
    ...members.map((m) => [`member:${m.user.id}`, displayName(m.user)] as const),
    ...roles.map((r) => [`role:${r.id}`, r.name] as const),
    ...companies.map((c) => [`company:${c.id}`, c.name] as const),
  ]);
  const folder = path.at(-1);
  if (!folder) throw notFound('Klasör');
  return { folder, rows: panelRows(path, entries, (t, id) => names.get(`${t}:${id}`)) };
}

/** Hedef projede/kurumda var mı (kişi projenin üyesi olmalı) */
async function assertPrincipal(db: Db, projectId: string, type: PrincipalType, id: string) {
  const exists =
    type === 'all' ||
    (type === 'member' &&
      !!(await db.projectMember.findUnique({
        where: { projectId_userId: { projectId, userId: id } },
      }))) ||
    (type === 'role' && !!(await db.role.findUnique({ where: { id } }))) ||
    (type === 'company' && !!(await db.company.findUnique({ where: { id } })));
  if (!exists) throw new HttpError(400, 'invalid_principal', 'Yetki hedefi bulunamadı');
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
              `Üst klasörden "${FOLDER_LEVEL_LABELS[inherited]}" devralınıyor; daha düşük yetki verilemez`,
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
          if (count === 0) throw notFound('Yetki');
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
