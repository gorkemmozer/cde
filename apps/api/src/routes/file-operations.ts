import {
  FILE_EMAIL_DELAY_MS,
  canFolder,
  documentSchema,
  lockSchema,
  moveSchema,
  renameDocumentSchema,
  renameFolderSchema,
  searchKey,
  sortByName,
  trashSchema,
  type DerivativeKind,
  type DocumentAction,
  type FolderLevel,
  type Trash,
} from '@cde/shared';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { Prisma, type PrismaClient } from '@cde/db';
import {
  getActor,
  requireDocumentAccess,
  requireFolderAccess,
  type Actor,
} from '../access/access.js';
import { audit } from '../access/audit.js';
import { promoteMarkups } from '../markups/service.js';
import {
  assertCanAddVersion,
  assertDocumentAction,
  lockDocumentRow,
  nameTaken,
} from '../files/guard.js';
import { copyAttributeValues } from '../files/attributes.js';
import { notifyFolderSubscribers } from '../files/subscriptions.js';
import { queueEmails } from '../records/service.js';
import { deletedInfo, documentInclude, toDocument } from '../files/mapping.js';
import { conflict, forbidden, HttpError, notFound } from '../http/errors.js';
import type { JobQueue } from '../infra/jobs.js';
import type { UserStore } from './me.js';

type Tx = Prisma.TransactionClient;

export interface FileOperationDeps {
  db: PrismaClient;
  users: UserStore;
  jobs: JobQueue;
}

const docParams = z.object({ documentId: z.uuid() });
const folderParams = z.object({ folderId: z.uuid() });
const badRequest = (code: string, message: string) => new HttpError(400, code, message);

/** Silinmemiş dosya + klasöründeki erişim (klasör görünmüyorsa 404) */
async function loadDocument(db: PrismaClient, actor: Actor, documentId: string, deleted = false) {
  const doc = await db.document.findUnique({ where: { id: documentId } });
  if (!doc || Boolean(doc.deletedAt) !== deleted) throw notFound('File');
  // Klasörü görmeyen dosyanın varlığını da öğrenmez (404)
  const access = await requireDocumentAccess(db, actor, doc.folderId);
  return { doc, access };
}

/**
 * Transaction içinde dosya satırını kilitler ve kararı güncel satırla yeniden verir (dilim 1.8a):
 * ön denetimden sonra başka biri kilitlediyse 423, silindiyse/taşındıysa 409.
 */
async function recheck(
  tx: Tx,
  doc: { id: string; folderId: string },
  level: FolderLevel,
  actorId: string,
  action: DocumentAction,
  deleted = false,
) {
  const fresh = await lockDocumentRow(tx, doc.id);
  if (Boolean(fresh.deletedAt) !== deleted || fresh.folderId !== doc.folderId)
    throw conflict('The file changed in the meantime; refresh the page');
  assertDocumentAction(level, fresh, actorId, action);
  return fresh;
}

async function documentItem(db: PrismaClient | Tx, id: string) {
  const item = toDocument(
    await db.document.findUniqueOrThrow({ where: { id }, include: documentInclude }),
  );
  if (!item) throw new Error('The file has no version');
  return item;
}

/**
 * Var olan bir S3 nesnesinden yeni sürüm (ADR 0011: nesne kopyalanmaz). Hazır türevler aynı
 * anahtarla taşınır; hazır olmayanlar yeni sürüm için kuyruklanacak türler olarak döner.
 */
async function addVersionFrom(
  tx: Tx,
  documentId: string,
  sourceVersionId: string,
  actorId: string,
  restored: boolean,
) {
  const source = await tx.version.findUniqueOrThrow({
    where: { id: sourceVersionId },
    include: { derivatives: true },
  });
  const last = await tx.version.aggregate({ where: { documentId }, _max: { number: true } });
  const toQueue: DerivativeKind[] = [];
  const version = await tx.version.create({
    data: {
      documentId,
      number: (last._max.number ?? 0) + 1,
      storageKey: source.storageKey,
      sizeBytes: source.sizeBytes,
      contentType: source.contentType,
      uploadedById: actorId,
      restoredFromId: restored ? source.id : null,
      derivatives: {
        create: source.derivatives.map((d) => {
          if (d.status === 'ready' && d.storageKey) {
            return { kind: d.kind, status: 'ready' as const, storageKey: d.storageKey };
          }
          toQueue.push(d.kind);
          return { kind: d.kind };
        }),
      },
    },
  });
  await promoteMarkups(tx, version);
  // Öznitelikler kaynak sürümden (güncel yap: eski sürümün değerleri; kopya: kaynak dosyanınkiler)
  await copyAttributeValues(tx, source.id, version.id);
  return { version, toQueue };
}

/** Eşzamanlı sürüm numarası çakışmasında (P2002) tekrar dener */
async function withVersionRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const retry =
        attempt < 5 &&
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002' &&
        String(err.meta?.target ?? '').includes('number');
      if (!retry) throw err;
    }
  }
}

async function enqueue(
  jobs: JobQueue,
  log: FastifyBaseLogger,
  versionId: string,
  kinds: DerivativeKind[],
) {
  for (const kind of kinds) {
    await jobs.enqueueConvert({ versionId, kind }).catch((err: unknown) => {
      log.error({ err, versionId, kind }, 'convert job enqueue failed');
    });
  }
}

/** Aynı adlı (silinenler dahil) dosya/klasör kontrolü */
async function assertDocumentNameFree(db: PrismaClient | Tx, folderId: string, name: string) {
  const other = await db.document.findUnique({ where: { folderId_name: { folderId, name } } });
  if (other) throw nameTaken(name, Boolean(other.deletedAt));
}
async function assertFolderNameFree(db: PrismaClient | Tx, parentId: string, name: string) {
  const other = await db.folder.findUnique({ where: { parentId_name: { parentId, name } } });
  if (other) throw nameTaken(name, Boolean(other.deletedAt));
}

export function fileOperationRoutes({ db, users, jobs }: FileOperationDeps) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    // --- Dosyalar ---

    r.patch(
      '/documents/:documentId',
      {
        schema: {
          params: docParams,
          body: renameDocumentSchema,
          response: { 200: documentSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { doc, access } = await loadDocument(db, actor, request.params.documentId);
        assertDocumentAction(access.level, doc, actor.id, 'rename');
        const { name } = request.body;
        if (name === doc.name) return documentItem(db, doc.id);
        await assertDocumentNameFree(db, doc.folderId, name);
        return db.$transaction(async (tx) => {
          await recheck(tx, doc, access.level, actor.id, 'rename');
          await tx.document.update({
            where: { id: doc.id },
            data: { name, nameSearch: searchKey(name) },
          });
          await audit(tx, {
            projectId: doc.projectId,
            actorId: actor.id,
            action: 'document.rename',
            entityType: 'document',
            entityId: doc.id,
            data: { from: doc.name, to: name },
          });
          return documentItem(tx, doc.id);
        });
      },
    );

    r.post(
      '/documents/:documentId/move',
      { schema: { params: docParams, body: moveSchema, response: { 200: documentSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const { doc, access } = await loadDocument(db, actor, request.params.documentId);
        assertDocumentAction(access.level, doc, actor.id, 'move');
        const { targetFolderId } = request.body;
        if (targetFolderId === doc.folderId) return documentItem(db, doc.id);
        const target = await requireFolderAccess(db, actor, targetFolderId, 'document.upload');
        if (target.folder.projectId !== doc.projectId)
          throw badRequest('other_project', 'A file cannot be moved to another project');
        await assertDocumentNameFree(db, targetFolderId, doc.name);
        return db.$transaction(async (tx) => {
          await recheck(tx, doc, access.level, actor.id, 'move');
          await tx.document.update({ where: { id: doc.id }, data: { folderId: targetFolderId } });
          await audit(tx, {
            projectId: doc.projectId,
            actorId: actor.id,
            action: 'document.move',
            entityType: 'document',
            entityId: doc.id,
            data: { from: doc.folderId, to: targetFolderId },
          });
          return documentItem(tx, doc.id);
        });
      },
    );

    r.post(
      '/documents/:documentId/copy',
      { schema: { params: docParams, body: moveSchema, response: { 201: documentSchema } } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { doc, access } = await loadDocument(db, actor, request.params.documentId);
        if (!canFolder(access.level, 'document.download')) throw forbidden();
        const { targetFolderId } = request.body;
        if (targetFolderId === doc.folderId)
          throw badRequest('same_folder', 'A file cannot be copied into the same folder');
        const target = await requireFolderAccess(db, actor, targetFolderId, 'document.upload');
        if (target.folder.projectId !== doc.projectId)
          throw badRequest('other_project', 'A file cannot be copied to another project');
        const latest = await db.version.findFirstOrThrow({
          where: { documentId: doc.id },
          orderBy: { number: 'desc' },
        });

        const { documentId, versionId, toQueue, emails } = await withVersionRetry(() =>
          db.$transaction(async (tx) => {
            // Hedefte aynı ad varsa onun yeni sürümü olur (silinmişse geri gelir)
            const same = await tx.document.findUnique({
              where: { folderId_name: { folderId: targetFolderId, name: doc.name } },
              select: { id: true },
            });
            const existing = same ? await lockDocumentRow(tx, same.id) : null;
            // Silinmiş hedefi yalnızca geri yükleyebilen getirir (ADR 0011, 1.8a)
            if (existing) assertCanAddVersion(target.level, existing, actor.id);
            const into = existing
              ? await tx.document.update({
                  where: { id: existing.id },
                  data: { deletedAt: null, deletedById: null },
                })
              : await tx.document.create({
                  data: {
                    projectId: doc.projectId,
                    folderId: targetFolderId,
                    name: doc.name,
                    nameSearch: searchKey(doc.name),
                    createdById: actor.id,
                  },
                });
            const { version, toQueue } = await addVersionFrom(
              tx,
              into.id,
              latest.id,
              actor.id,
              false,
            );
            await audit(tx, {
              projectId: doc.projectId,
              actorId: actor.id,
              action: 'document.copy',
              entityType: 'document',
              entityId: into.id,
              data: {
                sourceDocumentId: doc.id,
                sourceVersionId: latest.id,
                number: version.number,
              },
            });
            const emails = await notifyFolderSubscribers(tx, {
              projectId: doc.projectId,
              folderId: targetFolderId,
              actorId: actor.id,
              file: { documentId: into.id, name: into.name, versionNumber: version.number },
            });
            return { documentId: into.id, versionId: version.id, toQueue, emails };
          }),
        );
        await enqueue(jobs, request.log, versionId, toQueue);
        await queueEmails(jobs, request.log, emails, { delayMs: FILE_EMAIL_DELAY_MS });
        return reply.code(201).send(await documentItem(db, documentId));
      },
    );

    r.delete(
      '/documents/:documentId',
      { schema: { params: docParams } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { doc, access } = await loadDocument(db, actor, request.params.documentId);
        assertDocumentAction(access.level, doc, actor.id, 'delete');
        await db.$transaction(async (tx) => {
          await recheck(tx, doc, access.level, actor.id, 'delete');
          await tx.document.update({
            where: { id: doc.id },
            data: { deletedAt: new Date(), deletedById: actor.id },
          });
          await audit(tx, {
            projectId: doc.projectId,
            actorId: actor.id,
            action: 'document.delete',
            entityType: 'document',
            entityId: doc.id,
            data: { name: doc.name },
          });
        });
        return reply.code(204).send();
      },
    );

    r.post(
      '/documents/:documentId/restore',
      { schema: { params: docParams, response: { 200: documentSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const { doc, access } = await loadDocument(db, actor, request.params.documentId, true);
        assertDocumentAction(access.level, doc, actor.id, 'restore');
        return db.$transaction(async (tx) => {
          await recheck(tx, doc, access.level, actor.id, 'restore', true);
          await tx.document.update({
            where: { id: doc.id },
            data: { deletedAt: null, deletedById: null },
          });
          await audit(tx, {
            projectId: doc.projectId,
            actorId: actor.id,
            action: 'document.restore',
            entityType: 'document',
            entityId: doc.id,
            data: { name: doc.name },
          });
          return documentItem(tx, doc.id);
        });
      },
    );

    r.put(
      '/documents/:documentId/lock',
      { schema: { params: docParams, body: lockSchema, response: { 200: documentSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const { doc, access } = await loadDocument(db, actor, request.params.documentId);
        const { locked } = request.body;
        assertDocumentAction(access.level, doc, actor.id, locked ? 'lock' : 'unlock');
        return db.$transaction(async (tx) => {
          const fresh = await recheck(tx, doc, access.level, actor.id, locked ? 'lock' : 'unlock');
          // Kendi kilidini yeniden kilitlemek değişiklik yapmaz
          if (locked && fresh.lockedById === actor.id) return documentItem(tx, doc.id);
          await tx.document.update({
            where: { id: doc.id },
            data: locked
              ? { lockedById: actor.id, lockedAt: new Date() }
              : { lockedById: null, lockedAt: null },
          });
          await audit(tx, {
            projectId: doc.projectId,
            actorId: actor.id,
            action: locked ? 'document.lock' : 'document.unlock',
            entityType: 'document',
            entityId: doc.id,
            data: locked ? {} : { lockedById: fresh.lockedById },
          });
          return documentItem(tx, doc.id);
        });
      },
    );

    r.post(
      '/versions/:versionId/make-current',
      {
        schema: {
          params: z.object({ versionId: z.uuid() }),
          response: { 201: documentSchema },
        },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const source = await db.version.findUnique({ where: { id: request.params.versionId } });
        if (!source) throw notFound('Version');
        const { doc, access } = await loadDocument(db, actor, source.documentId);
        assertDocumentAction(access.level, doc, actor.id, 'makeCurrent');
        const { versionId, toQueue } = await withVersionRetry(() =>
          db.$transaction(async (tx) => {
            await recheck(tx, doc, access.level, actor.id, 'makeCurrent');
            const last = await tx.version.aggregate({
              where: { documentId: doc.id },
              _max: { number: true },
            });
            if (last._max.number === source.number)
              throw badRequest('already_current', 'This version is already current');
            const { version, toQueue } = await addVersionFrom(
              tx,
              doc.id,
              source.id,
              actor.id,
              true,
            );
            await audit(tx, {
              projectId: doc.projectId,
              actorId: actor.id,
              action: 'version.restore',
              entityType: 'version',
              entityId: version.id,
              data: { documentId: doc.id, from: source.number, number: version.number },
            });
            return { versionId: version.id, toQueue };
          }),
        );
        await enqueue(jobs, request.log, versionId, toQueue);
        return reply.code(201).send(await documentItem(db, doc.id));
      },
    );

    // --- Klasörler ---

    const notRoot = (f: { parentId: string | null }, what: string) => {
      if (!f.parentId) throw badRequest('root_folder', `The root folder cannot be ${what}`);
    };

    r.patch(
      '/folders/:folderId',
      { schema: { params: folderParams, body: renameFolderSchema } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { folder } = await requireFolderAccess(
          db,
          actor,
          request.params.folderId,
          'folder.manage',
        );
        notRoot(folder, 'renamed');
        const { name } = request.body;
        if (name !== folder.name) {
          await assertFolderNameFree(db, folder.parentId ?? '', name);
          await db.$transaction(async (tx) => {
            await tx.folder.update({
              where: { id: folder.id },
              data: { name, nameSearch: searchKey(name) },
            });
            await audit(tx, {
              projectId: folder.projectId,
              actorId: actor.id,
              action: 'folder.rename',
              entityType: 'folder',
              entityId: folder.id,
              data: { from: folder.name, to: name },
            });
          });
        }
        return reply.code(204).send();
      },
    );

    r.post(
      '/folders/:folderId/move',
      { schema: { params: folderParams, body: moveSchema } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { folder } = await requireFolderAccess(
          db,
          actor,
          request.params.folderId,
          'folder.manage',
        );
        notRoot(folder, 'moved');
        const { targetFolderId } = request.body;
        if (targetFolderId === folder.parentId) return reply.code(204).send();
        const target = await requireFolderAccess(db, actor, targetFolderId, 'folder.create');
        if (target.folder.projectId !== folder.projectId)
          throw badRequest('other_project', 'A folder cannot be moved to another project');
        if (target.path.some((p) => p.id === folder.id))
          throw badRequest('into_itself', 'A folder cannot be moved into itself');
        await assertFolderNameFree(db, targetFolderId, folder.name);
        await db.$transaction(async (tx) => {
          await tx.folder.update({ where: { id: folder.id }, data: { parentId: targetFolderId } });
          await audit(tx, {
            projectId: folder.projectId,
            actorId: actor.id,
            action: 'folder.move',
            entityType: 'folder',
            entityId: folder.id,
            data: { from: folder.parentId, to: targetFolderId },
          });
        });
        return reply.code(204).send();
      },
    );

    r.delete('/folders/:folderId', { schema: { params: folderParams } }, async (request, reply) => {
      const actor = await getActor(request, users);
      const { folder } = await requireFolderAccess(
        db,
        actor,
        request.params.folderId,
        'folder.manage',
      );
      notRoot(folder, 'silinemez');
      await db.$transaction(async (tx) => {
        await tx.folder.update({
          where: { id: folder.id },
          data: { deletedAt: new Date(), deletedById: actor.id },
        });
        await audit(tx, {
          projectId: folder.projectId,
          actorId: actor.id,
          action: 'folder.delete',
          entityType: 'folder',
          entityId: folder.id,
          data: { name: folder.name },
        });
      });
      return reply.code(204).send();
    });

    r.post(
      '/folders/:folderId/restore',
      { schema: { params: folderParams } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { folder } = await requireFolderAccess(
          db,
          actor,
          request.params.folderId,
          'folder.manage',
          {
            deleted: true,
          },
        );
        await db.$transaction(async (tx) => {
          await tx.folder.update({
            where: { id: folder.id },
            data: { deletedAt: null, deletedById: null },
          });
          await audit(tx, {
            projectId: folder.projectId,
            actorId: actor.id,
            action: 'folder.restore',
            entityType: 'folder',
            entityId: folder.id,
            data: { name: folder.name },
          });
        });
        return reply.code(204).send();
      },
    );

    r.get(
      '/folders/:folderId/trash',
      { schema: { params: folderParams, response: { 200: trashSchema } } },
      async (request): Promise<Trash> => {
        const actor = await getActor(request, users);
        const access = await requireFolderAccess(
          db,
          actor,
          request.params.folderId,
          'document.read',
        );
        const deletedBy = { select: { id: true, name: true, username: true } } as const;
        const [folders, documents] = await Promise.all([
          db.folder.findMany({
            where: { parentId: access.folder.id, deletedAt: { not: null } },
            include: { deletedBy },
          }),
          db.document.findMany({
            where: { folderId: access.folder.id, deletedAt: { not: null } },
            include: documentInclude,
          }),
        ]);
        return {
          // Silinen alt klasör, kişinin görebildiği seviyedeyse listelenir
          folders: sortByName(
            folders.filter((f) => (access.levels.get(f.id) ?? 'none') !== 'none'),
          ).map((f) => ({ id: f.id, name: f.name, ...deletedInfo(f) })),
          documents: sortByName(
            documents.flatMap((d) => {
              const item = toDocument(d);
              return item ? [{ ...item, ...deletedInfo(d) }] : [];
            }),
          ),
        };
      },
    );
  };
}
