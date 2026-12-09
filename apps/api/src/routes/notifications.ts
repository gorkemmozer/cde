import {
  notificationListSchema,
  notificationSettingsSchema,
  updateNotificationSettingsSchema,
  type NotificationList,
} from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '@cde/db';
import { getActor } from '../access/access.js';
import { audit } from '../access/audit.js';
import { notFound } from '../http/errors.js';
import { loadNotificationSettings } from '../notifications/settings.js';
import type { UserStore } from './me.js';

/** Yalnızca hâlâ üyesi olunan, arşivlenmemiş projelerin bildirimleri görünür */
const visible = (userId: string): Prisma.NotificationWhereInput => ({
  userId,
  OR: [{ projectId: null }, { project: { archivedAt: null, members: { some: { userId } } } }],
});

export function notificationRoutes(db: PrismaClient, users: UserStore) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.get(
      '/notifications',
      {
        schema: {
          querystring: z.object({ limit: z.coerce.number().int().min(1).max(100).default(30) }),
          response: { 200: notificationListSchema },
        },
      },
      async (request): Promise<NotificationList> => {
        const actor = await getActor(request, users);
        const where = visible(actor.id);
        const [items, unread] = await Promise.all([
          db.notification.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            take: request.query.limit,
          }),
          db.notification.count({ where: { ...where, readAt: null } }),
        ]);
        return {
          unread,
          items: items.map((n) => ({
            id: n.id,
            projectId: n.projectId,
            recordId: n.recordId,
            kind: n.kind,
            data: (n.data ?? {}) as Record<string, unknown>,
            createdAt: n.createdAt.toISOString(),
            readAt: n.readAt?.toISOString() ?? null,
          })),
        };
      },
    );

    r.post(
      '/notifications/:id/read',
      { schema: { params: z.object({ id: z.uuid() }) } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { count } = await db.notification.updateMany({
          where: { id: request.params.id, userId: actor.id, readAt: null },
          data: { readAt: new Date() },
        });
        if (count === 0) {
          const exists = await db.notification.count({
            where: { id: request.params.id, userId: actor.id },
          });
          if (!exists) throw notFound('Notification');
        }
        return reply.code(204).send();
      },
    );

    r.post('/notifications/read-all', async (request, reply) => {
      const actor = await getActor(request, users);
      await db.notification.updateMany({
        where: { userId: actor.id, readAt: null },
        data: { readAt: new Date() },
      });
      return reply.code(204).send();
    });

    // E-posta ayarları (2.11b): konu başına anında / günlük özet / kapalı, özet saati
    r.get(
      '/me/notification-settings',
      { schema: { response: { 200: notificationSettingsSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        return loadNotificationSettings(db, actor.id);
      },
    );

    r.put(
      '/me/notification-settings',
      {
        schema: {
          body: updateNotificationSettingsSchema,
          response: { 200: notificationSettingsSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const cur = await loadNotificationSettings(db, actor.id);
        const b = request.body;
        const next = {
          issues: b.issues ?? cur.issues,
          rfis: b.rfis ?? cur.rfis,
          files: b.files ?? cur.files,
          digestHour: b.digestHour ?? cur.digestHour,
        };
        await db.$transaction(async (tx) => {
          await tx.notificationSettings.upsert({
            where: { userId: actor.id },
            create: { userId: actor.id, ...next },
            update: next,
          });
          await audit(tx, {
            projectId: null,
            actorId: actor.id,
            action: 'notification.preference',
            entityType: 'user',
            entityId: actor.id,
            data: request.body,
          });
        });
        return loadNotificationSettings(db, actor.id);
      },
    );
  };
}
