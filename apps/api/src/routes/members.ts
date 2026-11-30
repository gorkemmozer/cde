import { addMemberSchema, memberSchema, updateMemberSchema, type Member } from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getActor, requireProjectAccess } from '../access/access.js';
import { audit } from '../access/audit.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import { conflict, HttpError, notFound } from '../http/errors.js';
import type { UserStore } from './me.js';

const memberSelect = {
  role: true,
  user: { select: { id: true, username: true, name: true, email: true } },
} as const;

function toMember(m: Prisma.ProjectMemberGetPayload<{ select: typeof memberSelect }>): Member {
  return {
    userId: m.user.id,
    username: m.user.username,
    name: m.user.name,
    email: m.user.email,
    role: m.role,
  };
}

const projectParams = z.object({ projectId: z.uuid() });
const memberParams = z.object({ projectId: z.uuid(), userId: z.uuid() });

/** Son yöneticinin rolü düşürülemez veya projeden çıkarılamaz. */
async function assertNotLastAdmin(tx: Prisma.TransactionClient, projectId: string, userId: string) {
  const target = await tx.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
  });
  if (!target) throw notFound('Üye');
  if (target.role !== 'admin') return;
  const admins = await tx.projectMember.count({ where: { projectId, role: 'admin' } });
  if (admins <= 1) throw new HttpError(409, 'last_admin', 'Projenin son yöneticisi kaldırılamaz');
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
        await requireProjectAccess(db, actor, projectId, 'member.manage');
        const user = await db.user.findFirst({
          where: { email: { equals: request.body.email, mode: 'insensitive' } },
          select: { id: true },
        });
        if (!user) {
          throw new HttpError(
            404,
            'user_not_found',
            'Bu e-postayla kullanıcı yok; kişinin önce bir kez giriş yapması gerekir',
          );
        }
        const existing = await db.projectMember.findUnique({
          where: { projectId_userId: { projectId, userId: user.id } },
        });
        if (existing) throw conflict('Kullanıcı zaten projenin üyesi');

        const member = await db.$transaction(async (tx) => {
          const m = await tx.projectMember.create({
            data: { projectId, userId: user.id, role: request.body.role },
            select: memberSelect,
          });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'member.add',
            entityType: 'user',
            entityId: user.id,
            data: { role: request.body.role },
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
        await requireProjectAccess(db, actor, projectId, 'member.manage');
        return db.$transaction(async (tx) => {
          if (request.body.role !== 'admin') await assertNotLastAdmin(tx, projectId, userId);
          const m = await tx.projectMember
            .update({
              where: { projectId_userId: { projectId, userId } },
              data: { role: request.body.role },
              select: memberSelect,
            })
            .catch(() => {
              throw notFound('Üye');
            });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'member.role',
            entityType: 'user',
            entityId: userId,
            data: { role: request.body.role },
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
          await assertNotLastAdmin(tx, projectId, userId);
          await tx.projectMember.delete({ where: { projectId_userId: { projectId, userId } } });
          await tx.folderGrant.deleteMany({ where: { userId, folder: { projectId } } });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'member.remove',
            entityType: 'user',
            entityId: userId,
          });
        });
        return reply.code(204).send();
      },
    );
  };
}
