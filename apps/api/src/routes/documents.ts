import { documentVersionsSchema, downloadUrlSchema } from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getActor, requireFolderAccess } from '../access/access.js';
import { audit } from '../access/audit.js';
import { toVersion, versionInclude } from '../files/mapping.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { notFound } from '../http/errors.js';
import { PRESIGN_TTL_SECONDS, type FileStorage } from '../infra/storage.js';
import type { UserStore } from './me.js';

export function documentRoutes(db: PrismaClient, users: UserStore, storage: FileStorage) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.get(
      '/documents/:documentId/versions',
      {
        schema: {
          params: z.object({ documentId: z.uuid() }),
          response: { 200: documentVersionsSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const doc = await db.document.findUnique({
          where: { id: request.params.documentId },
          include: { versions: { orderBy: { number: 'desc' }, include: versionInclude } },
        });
        if (!doc || doc.deletedAt) throw notFound('Doküman');
        await requireFolderAccess(db, actor, doc.folderId, 'document.read');
        return {
          document: { id: doc.id, name: doc.name, folderId: doc.folderId },
          versions: doc.versions.map(toVersion),
        };
      },
    );

    r.get(
      '/versions/:versionId/download',
      {
        schema: { params: z.object({ versionId: z.uuid() }), response: { 200: downloadUrlSchema } },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const version = await db.version.findUnique({
          where: { id: request.params.versionId },
          include: {
            document: { select: { name: true, folderId: true, projectId: true, deletedAt: true } },
          },
        });
        if (!version || version.document.deletedAt) throw notFound('Sürüm');
        await requireFolderAccess(db, actor, version.document.folderId, 'document.read');
        await db.$transaction((tx) =>
          audit(tx, {
            projectId: version.document.projectId,
            actorId: actor.id,
            action: 'version.download',
            entityType: 'version',
            entityId: version.id,
          }),
        );
        const url = await storage.presignDownload(version.storageKey, version.document.name);
        return { url, expiresInSeconds: PRESIGN_TTL_SECONDS };
      },
    );
  };
}
