import {
  addMemberSchema,
  memberSchema,
  sortByName,
  updateMemberSchema,
  type Member,
} from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getActor, requireProjectAccess } from '../access/access.js';
import { audit } from '../access/audit.js';
import type { Prisma, PrismaClient } from '@cde/db';
import { conflict, forbidden, HttpError, notFound } from '../http/errors.js';
import type { UserStore } from './me.js';

const memberSelect = {
  isAdmin: true,
  company: { select: { id: true, name: true } },
  roles: { select: { role: { select: { id: true, name: true } } } },
  user: { select: { id: true, username: true, name: true, email: true } },
} as const;

function toMember(m: Prisma.ProjectMemberGetPayload<{ select: typeof memberSelect }>): Member {
  return {
    userId: m.user.id,
    username: m.user.username,
    name: m.user.name,
    email: m.user.email,
    isAdmin: m.isAdmin,
    company: m.company,
    roles: sortByName(m.roles.map((r) => r.role)),
  };
}

const projectParams = z.object({ projectId: z.uuid() });
const memberParams = z.object({ projectId: z.uuid(), userId: z.uuid() });

/**
 * Son proje yöneticisi yöneticilikten çıkarılamaz veya projeden çıkarılamaz. Proje satırı kilitlenir:
 * aynı anda iki yönetici birbirini düşürürse ikincisi güncel sayımı görür; işlemi yapanın hâlâ
 * yönetici olduğu da kilit altında yeniden denetlenir (2.12 bulgu 5).
 */
async function assertNotLastAdmin(
  tx: Prisma.TransactionClient,
  projectId: string,
  userId: string,
  actorId: string,
) {
  await tx.$queryRaw`SELECT 1 FROM projects WHERE id = ${projectId}::uuid FOR UPDATE`;
  const me = await tx.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId: actorId } },
  });
  if (!me?.isAdmin) throw forbidden();
  const target = await tx.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
  });
  if (!target) throw notFound('Member');
  if (!target.isAdmin) return;
  const admins = await tx.projectMember.count({ where: { projectId, isAdmin: true } });
  if (admins <= 1)
    throw new HttpError(409, 'last_admin', 'The project’s last administrator cannot be removed');
}

/** Şirket ve rollerin kurum listesinde var olduğunu doğrular. */
async function assertRefs(
  tx: Prisma.TransactionClient,
  companyId: string | null | undefined,
  roleIds: string[] | undefined,
) {
  if (companyId && !(await tx.company.findUnique({ where: { id: companyId } }))) {
    throw new HttpError(400, 'invalid_company', 'Company not found');
  }
  if (roleIds?.length) {
    const unique = [...new Set(roleIds)];
    if ((await tx.role.count({ where: { id: { in: unique } } })) !== unique.length) {
      throw new HttpError(400, 'invalid_role', 'Role not found');
    }
  }
}

export function memberRoutes(db: PrismaClient, users: UserStore) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.get(
      '/projects/:projectId/members',
      { schema: { params: projectParams, response: { 200: z.array(memberSchema) } } },
      async (request) => {
        const actor = await getActor(request, users);
        await requireProjectAccess(db, actor, request.params.projectId, 'member.read');
        const members = await db.projectMember.findMany({
          where: { projectId: request.params.projectId },
          select: memberSelect,
          orderBy: { user: { username: 'asc' } },
        });
        return members.map(toMember);
      },
    );

    r.post(
      '/projects/:projectId/members',
      { schema: { params: projectParams, body: addMemberSchema, response: { 201: memberSchema } } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const { email, isAdmin, companyId, roleIds, rootLevel } = request.body;
        await requireProjectAccess(db, actor, projectId, 'member.manage');
        // Yalnızca Keycloak'ta doğrulanmış e-posta eşleşir: kullanıcı e-postasını henüz giriş
        // yapmamış birinin adresine çevirip onun yerine eklenemez (dilim 1.8a)
        const matches = await db.user.findMany({
          where: { email: { equals: email, mode: 'insensitive' }, emailVerified: true },
          select: { id: true },
          take: 2,
        });
        const user = matches[0];
        if (!user) {
          throw new HttpError(
            404,
            'user_not_found',
            'No verified user has this email; the person must sign in once and verify their email first',
          );
        }
        if (matches.length > 1) {
          throw new HttpError(
            409,
            'ambiguous_email',
            'This email belongs to more than one user; contact your system administrator',
          );
        }
        const existing = await db.projectMember.findUnique({
          where: { projectId_userId: { projectId, userId: user.id } },
        });
        if (existing) throw conflict('The user is already a project member');

        const member = await db.$transaction(async (tx) => {
          await assertRefs(tx, companyId, roleIds);
          const m = await tx.projectMember.create({
            data: {
              projectId,
              userId: user.id,
              isAdmin,
              companyId,
              roles: { create: [...new Set(roleIds)].map((roleId) => ({ roleId })) },
            },
            select: memberSelect,
          });
          // Kolaylık: kök klasörde kişiye seviye (ADR 0010 §5); verilmezse hiçbir klasörü görmez
          if (rootLevel && !isAdmin) {
            const root = await tx.folder.findFirstOrThrow({
              where: { projectId, parentId: null },
              select: { id: true },
            });
            await tx.folderPermission.create({
              data: {
                folderId: root.id,
                principalType: 'member',
                principalId: user.id,
                level: rootLevel,
              },
            });
          }
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'member.add',
            entityType: 'user',
            entityId: user.id,
            data: { isAdmin, companyId, roleIds, rootLevel: rootLevel ?? null },
          });
          return m;
        });
        return reply.code(201).send(toMember(member));
      },
    );

    r.patch(
      '/projects/:projectId/members/:userId',
      {
        schema: { params: memberParams, body: updateMemberSchema, response: { 200: memberSchema } },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId, userId } = request.params;
        const { isAdmin, companyId, roleIds } = request.body;
        await requireProjectAccess(db, actor, projectId, 'member.manage');
        return db.$transaction(async (tx) => {
          if (isAdmin === false) await assertNotLastAdmin(tx, projectId, userId, actor.id);
          await assertRefs(tx, companyId, roleIds);
          const where = { projectId_userId: { projectId, userId } };
          if (!(await tx.projectMember.findUnique({ where }))) throw notFound('Member');
          if (roleIds) {
            await tx.projectMemberRole.deleteMany({ where: { projectId, userId } });
            await tx.projectMemberRole.createMany({
              data: [...new Set(roleIds)].map((roleId) => ({ projectId, userId, roleId })),
            });
          }
          const m = await tx.projectMember.update({
            where,
            data: {
              ...(isAdmin !== undefined && { isAdmin }),
              ...(companyId !== undefined && { companyId }),
            },
            select: memberSelect,
          });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'member.update',
            entityType: 'user',
            entityId: userId,
            data: request.body,
          });
          return toMember(m);
        });
      },
    );

    r.delete(
      '/projects/:projectId/members/:userId',
      { schema: { params: memberParams } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId, userId } = request.params;
        await requireProjectAccess(db, actor, projectId, 'member.manage');
        await db.$transaction(async (tx) => {
          await assertNotLastAdmin(tx, projectId, userId, actor.id);
          await tx.projectMember.delete({ where: { projectId_userId: { projectId, userId } } });
          // Kişiye verilmiş klasör yetkileri de kalkar (yeniden eklenirse sıfırdan başlar)
          await tx.folderPermission.deleteMany({
            where: { principalType: 'member', principalId: userId, folder: { projectId } },
          });
          await tx.toolPermission.deleteMany({
            where: { projectId, principalType: 'member', principalId: userId },
          });
          // Çıkarılan üyenin kilitleri açılır: aksi halde yalnızca Yönet seviyesi açabilirdi (2.11a)
          const locked = await tx.document.findMany({
            where: { projectId, lockedById: userId },
            select: { id: true },
          });
          if (locked.length) {
            await tx.document.updateMany({
              where: { id: { in: locked.map((d) => d.id) } },
              data: { lockedById: null, lockedAt: null },
            });
            for (const d of locked)
              await audit(tx, {
                projectId,
                actorId: actor.id,
                action: 'document.unlock',
                entityType: 'document',
                entityId: d.id,
                data: { lockedById: userId, reason: 'member_removed' },
              });
          }
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'member.remove',
            entityType: 'user',
            entityId: userId,
            data: { unlocked: locked.length },
          });
        });
        return reply.code(204).send();
      },
    );
  };
}
