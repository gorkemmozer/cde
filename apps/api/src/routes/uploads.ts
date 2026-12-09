import { randomUUID } from 'node:crypto';
import {
  FILE_EMAIL_DELAY_MS,
  completeUploadSchema,
  contentTypeFor,
  derivativeKindsFor,
  attachmentSchema,
  documentSchema,
  partCountFor,
  partSizeFor,
  partUrlsRequestSchema,
  partUrlsSchema,
  searchKey,
  startUploadSchema,
  uploadSessionSchema,
} from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getActor, requireFolderAccess, type Actor } from '../access/access.js';
import { audit } from '../access/audit.js';
import { promoteMarkups } from '../markups/service.js';
import { assertCanAddVersion, lockDocumentRow } from '../files/guard.js';
import { promoteAttributes } from '../files/attributes.js';
import { notifyFolderSubscribers } from '../files/subscriptions.js';
import { queueEmails } from '../records/service.js';
import { documentInclude, toDocument } from '../files/mapping.js';
import { Prisma, type PrismaClient } from '@cde/db';
import { conflict, HttpError, notFound } from '../http/errors.js';
import type { JobQueue } from '../infra/jobs.js';
import type { FileStorage } from '../infra/storage.js';
import { requireAttachmentTarget } from '../records/attachments.js';
import { createAttachmentFromUpload } from './issues.js';
import type { UserStore } from './me.js';

const uploadParams = z.object({ uploadId: z.uuid() });

export interface UploadDeps {
  db: PrismaClient;
  users: UserStore;
  storage: FileStorage;
  jobs: JobQueue;
}

const alreadyDone = () => conflict('The upload has already been completed or cancelled');

/**
 * Yüklemeyi transaction içinde sahiplenir: yalnızca hâlâ bekleyen satır tamamlanmış sayılır. Satır
 * kilidi nedeniyle eşzamanlı ikinci istek ilkinin bitmesini bekler ve 409 alır (2.12 bulgu 6).
 */
export async function claimUpload(tx: Prisma.TransactionClient, uploadId: string) {
  const claimed = await tx.upload.updateMany({
    where: { id: uploadId, status: 'pending' },
    data: { status: 'completed', finishedAt: new Date() },
  });
  if (claimed.count !== 1) throw alreadyDone();
}

/** Süren, bu kullanıcıya ait yüklemeyi getirir; başkasının yüklemesi görünmez (404). */
async function pendingUpload(db: PrismaClient, actor: Actor, uploadId: string) {
  const upload = await db.upload.findUnique({
    where: { id: uploadId },
    include: {
      folder: { select: { projectId: true } },
      record: { select: { projectId: true } },
    },
  });
  if (!upload || upload.createdById !== actor.id) throw notFound('Upload');
  if (upload.status !== 'pending') throw alreadyDone();
  const projectId = upload.folder?.projectId ?? upload.record?.projectId;
  if (!projectId) throw notFound('Upload');
  return { ...upload, projectId };
}

/**
 * Yükleme hedefine (klasör → dosya sürümü, kayıt → Issue eki) yazma yetkisi hâlâ var mı.
 * Yetkisi geri alınan (veya projeden çıkarılan) kişi devam edemez.
 */
async function authorizeTarget(
  db: PrismaClient,
  actor: Actor,
  upload: { folderId: string | null; recordId: string | null },
) {
  if (upload.recordId) {
    await requireAttachmentTarget(db, actor, upload.recordId);
    return { level: null };
  }
  if (!upload.folderId) throw notFound('Upload');
  const { level } = await requireFolderAccess(db, actor, upload.folderId, 'document.upload');
  return { level };
}

export function uploadRoutes({ db, users, storage, jobs }: UploadDeps) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.post(
      '/folders/:folderId/uploads',
      {
        schema: {
          params: z.object({ folderId: z.uuid() }),
          body: startUploadSchema,
          response: { 201: uploadSessionSchema },
        },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { folder, level } = await requireFolderAccess(
          db,
          actor,
          request.params.folderId,
          'document.upload',
        );
        const { fileName, sizeBytes } = request.body;
        // İstemcinin bildirdiği tür kullanılmaz: uzantıdan, güvenli listeden (stored XSS, 1.8a)
        const contentType = contentTypeFor(fileName);

        const existing = await db.document.findUnique({
          where: { folderId_name: { folderId: folder.id, name: fileName } },
          select: { id: true, name: true, createdById: true, lockedById: true, deletedAt: true },
        });
        // Kilitli dosyaya yeni sürüm yalnızca kilitleyenden; silinmişi yalnızca geri yükleyebilen
        // getirir (ADR 0011). Yükleme baştan reddedilir.
        if (existing) assertCanAddVersion(level, existing, actor.id);
        const storageKey = `projects/${folder.projectId}/uploads/${randomUUID()}/${fileName}`;
        const s3UploadId = await storage.createMultipart(storageKey, contentType);
        const partSize = partSizeFor(sizeBytes);
        const upload = await db.$transaction(async (tx) => {
          const u = await tx.upload.create({
            data: {
              folderId: folder.id,
              fileName,
              sizeBytes: BigInt(sizeBytes),
              contentType,
              partSize,
              s3UploadId,
              storageKey,
              createdById: actor.id,
            },
          });
          await audit(tx, {
            projectId: folder.projectId,
            actorId: actor.id,
            action: 'upload.start',
            entityType: 'upload',
            entityId: u.id,
            data: { folderId: folder.id, fileName, sizeBytes },
          });
          return u;
        });
        return reply.code(201).send({
          uploadId: upload.id,
          partSize,
          partCount: partCountFor(sizeBytes),
          existingDocumentId: existing?.id ?? null,
        });
      },
    );

    r.post(
      '/uploads/:uploadId/parts',
      {
        schema: {
          params: uploadParams,
          body: partUrlsRequestSchema,
          response: { 200: partUrlsSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const upload = await pendingUpload(db, actor, request.params.uploadId);
        // Yetkisi geri alınan (veya projeden çıkarılan) kişi S3'e yazmaya devam edemez
        await authorizeTarget(db, actor, upload);
        const max = partCountFor(Number(upload.sizeBytes));
        const bad = request.body.partNumbers.find((n) => n > max);
        if (bad)
          throw new HttpError(400, 'validation', `Part number ${bad} is invalid; at most ${max}`);
        const parts = await Promise.all(
          request.body.partNumbers.map(async (partNumber) => ({
            partNumber,
            url: await storage.presignPart(upload.storageKey, upload.s3UploadId, partNumber),
          })),
        );
        return { parts };
      },
    );

    r.post(
      '/uploads/:uploadId/complete',
      {
        schema: {
          params: uploadParams,
          body: completeUploadSchema,
          // Klasöre yükleme dosya, kayda yükleme ek döndürür
          response: { 201: z.union([documentSchema, attachmentSchema]) },
        },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const upload = await pendingUpload(db, actor, request.params.uploadId);
        // Yükleme sürerken yetki geri alınmış olabilir
        const { level } = await authorizeTarget(db, actor, upload);

        try {
          await storage.completeMultipart(upload.storageKey, upload.s3UploadId, request.body.parts);
        } catch (err) {
          // Eşzamanlı ikinci tamamlama: S3 yüklemeyi ilk istekle kapatmış olabilir (2.12 bulgu 6).
          // Nesne tam boyutta oluşmuşsa devam edilir; hangisinin tamamlayacağına transaction'daki
          // `claimUpload` karar verir (diğeri 409).
          const now = await db.upload.findUnique({ where: { id: upload.id } });
          if (now && now.status !== 'pending') throw alreadyDone();
          if ((await storage.size(upload.storageKey)) !== Number(upload.sizeBytes)) throw err;
        }
        const actual = await storage.size(upload.storageKey);
        if (actual !== Number(upload.sizeBytes)) {
          await storage.delete(upload.storageKey);
          await db.$transaction(async (tx) => {
            await tx.upload.update({
              where: { id: upload.id },
              data: { status: 'aborted', finishedAt: new Date() },
            });
            await audit(tx, {
              projectId: upload.projectId,
              actorId: actor.id,
              action: 'upload.reject',
              entityType: 'upload',
              entityId: upload.id,
              data: { reason: 'size_mismatch', expected: Number(upload.sizeBytes), actual },
            });
          });
          throw new HttpError(
            400,
            'size_mismatch',
            `The uploaded size (${actual ?? 0} bytes) does not match the expected size (${upload.sizeBytes} bytes)`,
          );
        }

        const { recordId, folderId } = upload;
        if (recordId) {
          const attachment = await db.$transaction(async (tx) => {
            await claimUpload(tx, upload.id);
            return createAttachmentFromUpload(tx, { ...upload, recordId }, upload.projectId, actor);
          });
          return reply.code(201).send(attachment);
        }
        if (!folderId || !level) throw notFound('Upload');
        const kinds = derivativeKindsFor(upload.fileName);
        // Sürüm numarası tamamlanırken verilir; eşzamanlı tamamlanmada benzersizlik ihlali → tekrar dene
        let created: { documentId: string; versionId: string; emails: string[] } | undefined;
        for (let attempt = 1; !created; attempt++) {
          try {
            created = await db.$transaction(async (tx) => {
              await claimUpload(tx, upload.id);
              const existing = await tx.document.findUnique({
                where: { folderId_name: { folderId, name: upload.fileName } },
                select: { id: true },
              });
              // Satır kilidi: kilit/silinme denetimi ile yeni sürüm arasında araya girilemez
              const found = existing ? await lockDocumentRow(tx, existing.id) : null;
              if (found) {
                assertCanAddVersion(level, found, actor.id);
                // Silinmiş dosyayla aynı adla yükleme onu geri getirir (ADR 0011)
                if (found.deletedAt) {
                  await tx.document.update({
                    where: { id: found.id },
                    data: { deletedAt: null, deletedById: null },
                  });
                }
              }
              const doc =
                found ??
                (await tx.document.create({
                  data: {
                    projectId: upload.projectId,
                    folderId,
                    name: upload.fileName,
                    nameSearch: searchKey(upload.fileName),
                    createdById: actor.id,
                  },
                }));
              const last = await tx.version.aggregate({
                where: { documentId: doc.id },
                _max: { number: true },
              });
              const version = await tx.version.create({
                data: {
                  documentId: doc.id,
                  number: (last._max.number ?? 0) + 1,
                  storageKey: upload.storageKey,
                  sizeBytes: upload.sizeBytes,
                  contentType: upload.contentType,
                  uploadedById: actor.id,
                  derivatives: { create: kinds.map((kind) => ({ kind })) },
                },
              });
              await tx.upload.update({
                where: { id: upload.id },
                data: { status: 'completed', finishedAt: new Date(), versionId: version.id },
              });
              await promoteMarkups(tx, version);
              await promoteAttributes(tx, version);
              await audit(tx, {
                projectId: upload.projectId,
                actorId: actor.id,
                action: 'version.create',
                entityType: 'version',
                entityId: version.id,
                data: {
                  documentId: doc.id,
                  name: upload.fileName,
                  number: version.number,
                  sizeBytes: Number(upload.sizeBytes),
                },
              });
              const emails = await notifyFolderSubscribers(tx, {
                projectId: upload.projectId,
                folderId,
                actorId: actor.id,
                file: { documentId: doc.id, name: doc.name, versionNumber: version.number },
              });
              return { documentId: doc.id, versionId: version.id, emails };
            });
          } catch (err) {
            if (
              attempt < 5 &&
              err instanceof Prisma.PrismaClientKnownRequestError &&
              err.code === 'P2002'
            )
              continue;
            throw err;
          }
        }

        // İşler commit sonrası eklenir; başarısız olursa türev "pending" kalır, yeniden kuyruklanabilir
        for (const kind of kinds) {
          await jobs
            .enqueueConvert({ versionId: created.versionId, kind })
            .catch((err: unknown) => {
              request.log.error(
                { err, versionId: created?.versionId, kind },
                'convert job enqueue failed',
              );
            });
        }

        await queueEmails(jobs, request.log, created.emails, { delayMs: FILE_EMAIL_DELAY_MS });

        const doc = await db.document.findUniqueOrThrow({
          where: { id: created.documentId },
          include: documentInclude,
        });
        const item = toDocument(doc);
        if (!item) throw new Error('The completed upload has no version');
        return reply.code(201).send(item);
      },
    );

    r.delete('/uploads/:uploadId', { schema: { params: uploadParams } }, async (request, reply) => {
      const actor = await getActor(request, users);
      const upload = await pendingUpload(db, actor, request.params.uploadId);
      await storage.abortMultipart(upload.storageKey, upload.s3UploadId);
      await db.$transaction(async (tx) => {
        await tx.upload.update({
          where: { id: upload.id },
          data: { status: 'aborted', finishedAt: new Date() },
        });
        await audit(tx, {
          projectId: upload.projectId,
          actorId: actor.id,
          action: 'upload.abort',
          entityType: 'upload',
          entityId: upload.id,
        });
      });
      return reply.code(204).send();
    });
  };
}
