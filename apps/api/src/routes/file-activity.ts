// Klasör aboneliği ve dosya etkinlikleri (dilim 2.10b, ADR 0021; Forma: Subscribe to Folder, View File
// Activities). Abonelik Görüntüle seviyesinde; etkinlikler Düzenle seviyesinde (Forma).
import {
  FILE_ACTIVITY_ACTIONS,
  FILE_ACTIVITY_LIMIT,
  fileActivityActionSchema,
  fileActivityListSchema,
  folderSubscriptionSchema,
  subscribeFolderSchema,
  type FileActivity,
  type FolderSubscription,
} from '@cde/shared';
import type { PrismaClient } from '@cde/db';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getActor, requireDocumentAccess } from '../access/access.js';
import { audit } from '../access/audit.js';
import { displayName } from '../access/principals.js';
import { folderChain } from '../files/subscriptions.js';
import { notFound } from '../http/errors.js';
import type { UserStore } from './me.js';

const idParams = z.object({ id: z.uuid() });

const str = (v: unknown) => (typeof v === 'string' ? v : null);
const num = (v: unknown) => (typeof v === 'number' ? v : null);
const strings = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

export function fileActivityRoutes({ db, users }: { db: PrismaClient; users: UserStore }) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    const subscription = async (folderId: string, userId: string): Promise<FolderSubscription> => {
      const chain = await db.$transaction((tx) => folderChain(tx, folderId));
      const subs = await db.folderSubscription.findMany({
        where: { userId, folderId: { in: chain.map((f) => f.id) } },
      });
      const own = subs.find((s) => s.folderId === folderId);
      // En yakın "alt klasörleriyle" abone olunan üst klasör
      const inherited = chain
        .slice(1)
        .find((f) => subs.some((s) => s.folderId === f.id && s.includeSubfolders));
      return {
        own: own ? { includeSubfolders: own.includeSubfolders } : null,
        inheritedFrom: inherited ? { id: inherited.id, name: inherited.name } : null,
      };
    };

    // --- Klasör aboneliği ---

    r.get(
      '/folders/:id/subscription',
      { schema: { params: idParams, response: { 200: folderSubscriptionSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        await requireDocumentAccess(db, actor, request.params.id, 'document.read');
        return subscription(request.params.id, actor.id);
      },
    );

    r.put(
      '/folders/:id/subscription',
      {
        schema: {
          params: idParams,
          body: subscribeFolderSchema,
          response: { 200: folderSubscriptionSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { folder } = await requireDocumentAccess(
          db,
          actor,
          request.params.id,
          'document.read',
        );
        const { includeSubfolders } = request.body;
        await db.$transaction(async (tx) => {
          await tx.folderSubscription.upsert({
            where: { folderId_userId: { folderId: folder.id, userId: actor.id } },
            create: { folderId: folder.id, userId: actor.id, includeSubfolders },
            update: { includeSubfolders },
          });
          await audit(tx, {
            projectId: folder.projectId,
            actorId: actor.id,
            action: 'folder.subscribe',
            entityType: 'folder',
            entityId: folder.id,
            data: { includeSubfolders },
          });
        });
        return subscription(folder.id, actor.id);
      },
    );

    r.delete(
      '/folders/:id/subscription',
      { schema: { params: idParams } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        // Yetkisi kalkmış klasörde de bırakılabilsin: yalnızca kendi satırı silinir
        const folder = await db.folder.findUnique({ where: { id: request.params.id } });
        if (!folder) throw notFound('Folder');
        await db.$transaction(async (tx) => {
          const { count } = await tx.folderSubscription.deleteMany({
            where: { folderId: folder.id, userId: actor.id },
          });
          if (!count) throw notFound('Subscription');
          await audit(tx, {
            projectId: folder.projectId,
            actorId: actor.id,
            action: 'folder.unsubscribe',
            entityType: 'folder',
            entityId: folder.id,
          });
        });
        return reply.code(204).send();
      },
    );

    // --- Dosya etkinlikleri ---

    r.get(
      '/documents/:id/activities',
      { schema: { params: idParams, response: { 200: fileActivityListSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const doc = await db.document.findUnique({ where: { id: request.params.id } });
        if (!doc || doc.deletedAt) throw notFound('File');
        const access = await requireDocumentAccess(db, actor, doc.folderId, 'document.edit');

        const versions = await db.version.findMany({
          where: { documentId: doc.id },
          select: { id: true, number: true },
        });
        const numberOf = new Map(versions.map((v) => [v.id, v.number]));
        const rows = await db.auditLog.findMany({
          where: {
            projectId: doc.projectId,
            action: { in: FILE_ACTIVITY_ACTIONS },
            OR: [
              { entityType: 'document', entityId: doc.id },
              { entityType: 'version', entityId: { in: versions.map((v) => v.id) } },
            ],
          },
          include: { actor: { select: { id: true, name: true, username: true } } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: FILE_ACTIVITY_LIMIT + 1,
        });
        const truncated = rows.length > FILE_ACTIVITY_LIMIT;
        const page = rows.slice(0, FILE_ACTIVITY_LIMIT);

        // Taşımada klasör adı yalnızca kişinin gezebildiği klasör için verilir
        const folderIds = new Set<string>();
        for (const row of page) {
          if (row.action !== 'document.move') continue;
          const d = (row.data ?? {}) as Record<string, unknown>;
          for (const id of [str(d.from), str(d.to)]) if (id) folderIds.add(id);
        }
        const folders = await db.folder.findMany({
          where: { id: { in: [...folderIds] } },
          select: { id: true, name: true },
        });
        const folderName = (id: string | null) => {
          if (!id || !access.traversable.has(id) || access.hidden.has(id)) return null;
          return folders.find((f) => f.id === id)?.name ?? null;
        };

        const items = page.flatMap((row): FileActivity[] => {
          const action = fileActivityActionSchema.safeParse(row.action);
          if (!action.success) return [];
          const d = (row.data ?? {}) as Record<string, unknown>;
          const item: FileActivity = {
            id: row.id.toString(),
            at: row.createdAt.toISOString(),
            action: action.data,
            actor: { id: row.actor.id, name: displayName(row.actor) },
            versionNumber:
              row.entityType === 'version' ? (numberOf.get(row.entityId) ?? null) : num(d.number),
            from: null,
            to: null,
            attributes: [],
          };
          switch (action.data) {
            case 'document.rename':
              return [{ ...item, from: str(d.from), to: str(d.to) }];
            case 'document.move':
              return [{ ...item, from: folderName(str(d.from)), to: folderName(str(d.to)) }];
            case 'document.attributes':
              return [{ ...item, attributes: strings(d.attributes) }];
            case 'version.restore': {
              const from = num(d.from);
              return [{ ...item, from: from === null ? null : String(from) }];
            }
            default:
              return [item];
          }
        });
        return { items, truncated };
      },
    );
  };
}
