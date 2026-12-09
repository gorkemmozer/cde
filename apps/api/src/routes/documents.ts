import {
  derivativeKindSchema,
  documentVersionsSchema,
  downloadUrlSchema,
  versionInfoSchema,
  isBrowserViewable,
} from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getActor, requireDocumentAccess } from '../access/access.js';
import { audit } from '../access/audit.js';
import { toVersion, versionInclude } from '../files/mapping.js';
import type { PrismaClient } from '@cde/db';
import { HttpError, notFound } from '../http/errors.js';
import { PRESIGN_TTL_SECONDS, type FileStorage } from '../infra/storage.js';
import type { UserStore } from './me.js';

export function documentRoutes(
  db: PrismaClient,
  users: UserStore,
  storage: FileStorage,
  derivatives: FileStorage,
) {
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
        if (!doc || doc.deletedAt) throw notFound('Document');
        await requireDocumentAccess(db, actor, doc.folderId);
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
        if (!version || version.document.deletedAt) throw notFound('Version');
        await requireDocumentAccess(db, actor, version.document.folderId, 'document.download');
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

    // Sürüm ve belgesi (2.9): dosyayı görebilene; görmeyene ve silinmişe 404
    r.get(
      '/versions/:versionId',
      {
        schema: { params: z.object({ versionId: z.uuid() }), response: { 200: versionInfoSchema } },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const version = await db.version.findUnique({
          where: { id: request.params.versionId },
          include: {
            document: {
              select: {
                id: true,
                name: true,
                folderId: true,
                deletedAt: true,
                _count: { select: { versions: true } },
              },
            },
          },
        });
        if (!version || version.document.deletedAt) throw notFound('Version');
        await requireDocumentAccess(db, actor, version.document.folderId);
        const d = version.document;
        return {
          document: { id: d.id, name: d.name, folderId: d.folderId },
          version: {
            id: version.id,
            number: version.number,
            createdAt: version.createdAt.toISOString(),
          },
          versionCount: d._count.versions,
        };
      },
    );

    // Tarayıcıda görüntüleme: yalnızca PDF (diğer türlerde 403 — "Yalnızca görüntüle" seviyesine
    // orijinal baytlar verilmez, ADR 0010 ek). Ek olarak indirtmez, işlem kaydına "görüntüleme" yazar.
    r.get(
      '/versions/:versionId/view-url',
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
        if (!version || version.document.deletedAt) throw notFound('Version');
        await requireDocumentAccess(db, actor, version.document.folderId);
        if (!isBrowserViewable(version.document.name)) {
          throw new HttpError(
            403,
            'not_viewable',
            'This file type cannot be viewed in the browser',
          );
        }
        await db.$transaction((tx) =>
          audit(tx, {
            projectId: version.document.projectId,
            actorId: actor.id,
            action: 'version.view',
            entityType: 'version',
            entityId: version.id,
          }),
        );
        return {
          url: await storage.presignView(version.storageKey, version.document.name),
          expiresInSeconds: PRESIGN_TTL_SECONDS,
        };
      },
    );

    // Görüntüleyici için dönüştürülmüş çıktı (ör. .frag); hazır değilse 409 ve durum
    r.get(
      '/versions/:versionId/derivatives/:kind',
      {
        schema: {
          params: z.object({ versionId: z.uuid(), kind: derivativeKindSchema }),
          response: { 200: downloadUrlSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { versionId, kind } = request.params;
        const version = await db.version.findUnique({
          where: { id: versionId },
          include: { document: { select: { folderId: true, projectId: true, deletedAt: true } } },
        });
        if (!version || version.document.deletedAt) throw notFound('Version');
        await requireDocumentAccess(db, actor, version.document.folderId);
        const d = await db.derivative.findUnique({
          where: { versionId_kind: { versionId, kind } },
        });
        if (!d) throw notFound('Viewable output');
        if (d.status !== 'ready' || !d.storageKey) {
          throw new HttpError(
            409,
            `derivative_${d.status}`,
            d.status === 'failed'
              ? `Conversion failed: ${d.error ?? ''}`
              : 'The file is not ready to view yet',
          );
        }
        // 3B görüntüleme de görüntüleme kaydı yazar (PDF'teki view-url ile aynı eylem)
        await db.$transaction((tx) =>
          audit(tx, {
            projectId: version.document.projectId,
            actorId: actor.id,
            action: 'version.view',
            entityType: 'version',
            entityId: version.id,
            data: { derivative: kind },
          }),
        );
        return {
          url: await derivatives.presignDownload(d.storageKey, `${kind}.bin`),
          expiresInSeconds: PRESIGN_TTL_SECONDS,
        };
      },
    );
  };
}
