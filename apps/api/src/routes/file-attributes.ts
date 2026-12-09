// Dosya öznitelikleri ve ayrıntılar paneli (dilim 2.10a; Forma: File Attributes, Edit Attribute
// Values, View File Details). Tanımları proje yöneticisi yönetir; klasöre eklemek Düzenle; çıkarmak,
// zorunluluk ve devrale dönmek Yönet ister; değerler `editAttributes` (yeniden adlandırmayla aynı).
import {
  bulkAttributeValuesSchema,
  canFolder,
  canViewRecord,
  createFileAttributeSchema,
  decideDocumentAction,
  documentDetailsSchema,
  documentSchema,
  fileAttributeSchema,
  folderAttributesSchema,
  searchKey,
  setDocumentAttributesSchema,
  setFolderAttributesSchema,
  sortByName,
  updateFileAttributeSchema,
} from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PrismaClient } from '@cde/db';
import {
  getActor,
  requireDocumentAccess,
  requireFolderAccess,
  requireProjectAccess,
  type Actor,
} from '../access/access.js';
import { audit } from '../access/audit.js';
import {
  applyAttributeValues,
  attributeSource,
  effectiveAttributes,
  toFileAttribute,
  versionValues,
} from '../files/attributes.js';
import { assertDocumentAction, lockDocumentRow } from '../files/guard.js';
import { documentInclude, toDocument } from '../files/mapping.js';
import { forbidden, HttpError, notFound } from '../http/errors.js';
import { issueAccess, issueState } from '../issues/service.js';
import type { UserStore } from './me.js';

const projectParams = z.object({ projectId: z.uuid() });
const idParams = z.object({ id: z.uuid() });
const conflict = (name: string | undefined) =>
  new HttpError(409, 'conflict', `An attribute named "${name ?? ''}" already exists`);

export function fileAttributeRoutes({ db, users }: { db: PrismaClient; users: UserStore }) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    const list = async (projectId: string) =>
      sortByName(await db.fileAttribute.findMany({ where: { projectId } })).map(toFileAttribute);

    // --- Proje düzeyi tanımlar ---

    r.get(
      '/projects/:projectId/file-attributes',
      { schema: { params: projectParams, response: { 200: z.array(fileAttributeSchema) } } },
      async (request) => {
        const actor = await getActor(request, users);
        await requireProjectAccess(db, actor, request.params.projectId, 'project.read');
        return list(request.params.projectId);
      },
    );

    r.post(
      '/projects/:projectId/file-attributes',
      {
        schema: {
          params: projectParams,
          body: createFileAttributeSchema,
          response: { 201: fileAttributeSchema },
        },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        await requireProjectAccess(db, actor, projectId, 'project.manage');
        const { name, kind, options, description } = request.body;
        const row = await db.$transaction(async (tx) => {
          const row = await tx.fileAttribute
            .create({
              data: {
                projectId,
                name,
                nameSearch: searchKey(name),
                kind,
                options: kind === 'list' ? options : [],
                description,
              },
            })
            .catch(() => {
              throw conflict(name);
            });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'file_attribute.create',
            entityType: 'file_attribute',
            entityId: row.id,
            data: { name, kind },
          });
          return row;
        });
        return reply.code(201).send(toFileAttribute(row));
      },
    );

    const loadAttribute = async (actor: Actor, id: string) => {
      const row = await db.fileAttribute.findUnique({ where: { id } });
      if (!row) throw notFound('Attribute');
      await requireProjectAccess(db, actor, row.projectId, 'project.manage');
      return row;
    };

    r.patch(
      '/file-attributes/:id',
      {
        schema: {
          params: idParams,
          body: updateFileAttributeSchema,
          response: { 200: fileAttributeSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const row = await loadAttribute(actor, request.params.id);
        const { name, options, description } = request.body;
        if (options !== undefined && row.kind !== 'list')
          throw new HttpError(400, 'invalid_options', 'Only a dropdown has values');
        if (options !== undefined && options.length === 0)
          throw new HttpError(400, 'invalid_options', 'A dropdown needs at least one value');
        const updated = await db.$transaction(async (tx) => {
          const updated = await tx.fileAttribute
            .update({
              where: { id: row.id },
              data: {
                ...(name !== undefined && { name, nameSearch: searchKey(name) }),
                ...(options !== undefined && { options }),
                ...(description !== undefined && { description }),
              },
            })
            .catch(() => {
              throw conflict(name);
            });
          await audit(tx, {
            projectId: row.projectId,
            actorId: actor.id,
            action: 'file_attribute.update',
            entityType: 'file_attribute',
            entityId: row.id,
            data: { fields: Object.keys(request.body) },
          });
          return updated;
        });
        return toFileAttribute(updated);
      },
    );

    r.delete('/file-attributes/:id', { schema: { params: idParams } }, async (request, reply) => {
      const actor = await getActor(request, users);
      const row = await loadAttribute(actor, request.params.id);
      await db.$transaction(async (tx) => {
        // Değeri girilmiş öznitelik silinmez (veri kaybı); klasörlerden çıkarılması yeter
        if (await tx.versionAttributeValue.count({ where: { attributeId: row.id } }))
          throw new HttpError(
            409,
            'in_use',
            'Some files have a value for this attribute; it cannot be deleted but can be removed from folders',
          );
        await tx.fileAttribute.delete({ where: { id: row.id } });
        await audit(tx, {
          projectId: row.projectId,
          actorId: actor.id,
          action: 'file_attribute.delete',
          entityType: 'file_attribute',
          entityId: row.id,
          data: { name: row.name },
        });
      });
      return reply.code(204).send();
    });

    // --- Klasör ayarı ---

    const folderSettings = async (folderId: string, level: Parameters<typeof canFolder>[0]) => {
      const source = await attributeSource(db, folderId);
      const own = source?.id === folderId;
      const items = source
        ? await db.folderAttribute.findMany({
            where: { folderId: source.id },
            orderBy: { position: 'asc' },
            select: { attributeId: true, required: true },
          })
        : [];
      return {
        own,
        inheritedFrom: own || !source ? null : source,
        items,
        canEdit: canFolder(level, 'document.edit'),
        canManage: canFolder(level, 'folder.manage'),
      };
    };

    r.get(
      '/folders/:id/attributes',
      { schema: { params: idParams, response: { 200: folderAttributesSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const access = await requireDocumentAccess(db, actor, request.params.id);
        return folderSettings(access.folder.id, access.level);
      },
    );

    r.put(
      '/folders/:id/attributes',
      {
        schema: {
          params: idParams,
          body: setFolderAttributesSchema,
          response: { 200: folderAttributesSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const access = await requireFolderAccess(db, actor, request.params.id, 'document.edit');
        const folder = access.folder;
        const before = await folderSettings(folder.id, access.level);
        const b = request.body;
        const next = b.inherit ? null : b.items;
        // Zorunluluğu değiştirmek ve var olanı çıkarmak Yönet ister (Forma); devrali bırakmak da
        const removes = before.items.some(
          (i) => !next?.some((n) => n.attributeId === i.attributeId),
        );
        const requiredChanges = (next ?? []).some(
          (n) =>
            n.required !==
            (before.items.find((i) => i.attributeId === n.attributeId)?.required ?? false),
        );
        if ((removes || requiredChanges || b.inherit) && !before.canManage) throw forbidden();
        if (next) {
          const own = await db.fileAttribute.count({
            where: { projectId: folder.projectId, id: { in: next.map((n) => n.attributeId) } },
          });
          if (own !== next.length)
            throw new HttpError(400, 'invalid_attribute', 'Attribute not found');
        }
        await db.$transaction(async (tx) => {
          await tx.folderAttribute.deleteMany({ where: { folderId: folder.id } });
          if (next)
            await tx.folderAttribute.createMany({
              data: next.map((n, position) => ({ folderId: folder.id, ...n, position })),
            });
          await tx.folder.update({ where: { id: folder.id }, data: { ownAttributes: !b.inherit } });
          await audit(tx, {
            projectId: folder.projectId,
            actorId: actor.id,
            action: 'folder.attributes',
            entityType: 'folder',
            entityId: folder.id,
            data: b.inherit ? { inherit: true } : { items: next },
          });
        });
        return folderSettings(folder.id, access.level);
      },
    );

    // --- Değerler ---

    /** Bir dosyanın güncel sürümüne değer yazar (transaction içinde, satır kilitli) */
    const setValues = async (
      actor: Actor,
      documentId: string,
      values: Record<string, string | null>,
      expectFolderId?: string,
    ) => {
      const doc = await db.document.findUnique({ where: { id: documentId } });
      if (!doc || doc.deletedAt || (expectFolderId && doc.folderId !== expectFolderId))
        throw notFound('File');
      const access = await requireDocumentAccess(db, actor, doc.folderId);
      assertDocumentAction(access.level, doc, actor.id, 'editAttributes');
      const effective = await effectiveAttributes(db, doc.folderId);
      return { doc, access, effective, values };
    };
    const write = async (
      tx: Parameters<Parameters<PrismaClient['$transaction']>[0]>[0],
      actor: Actor,
      w: Awaited<ReturnType<typeof setValues>>,
    ) => {
      const current = await lockDocumentRow(tx, w.doc.id);
      if (current.deletedAt) throw notFound('File');
      assertDocumentAction(w.access.level, current, actor.id, 'editAttributes');
      const latest = await tx.version.findFirstOrThrow({
        where: { documentId: w.doc.id },
        orderBy: { number: 'desc' },
      });
      const changed = await applyAttributeValues(tx, latest.id, w.effective, w.values);
      if (changed.length)
        await audit(tx, {
          projectId: w.doc.projectId,
          actorId: actor.id,
          action: 'document.attributes',
          entityType: 'document',
          entityId: w.doc.id,
          data: { versionId: latest.id, number: latest.number, attributes: changed },
        });
      return changed;
    };

    r.put(
      '/documents/:id/attributes',
      {
        schema: {
          params: idParams,
          body: setDocumentAttributesSchema,
          response: { 200: documentSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const w = await setValues(actor, request.params.id, request.body.values);
        await db.$transaction((tx) => write(tx, actor, w));
        const doc = toDocument(
          await db.document.findUniqueOrThrow({
            where: { id: w.doc.id },
            include: documentInclude,
          }),
        );
        if (!doc) throw notFound('File');
        return doc;
      },
    );

    /** Toplu düzenleme (Forma: tablo): hepsi geçerliyse tek transaction'da yazılır */
    r.patch(
      '/folders/:id/attribute-values',
      {
        schema: {
          params: idParams,
          body: bulkAttributeValuesSchema,
          response: { 200: z.object({ updated: z.number().int() }) },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const access = await requireDocumentAccess(db, actor, request.params.id);
        const ids = request.body.rows.map((row) => row.documentId);
        if (new Set(ids).size !== ids.length)
          throw new HttpError(400, 'duplicate', 'The same file was given more than once');
        const prepared: Awaited<ReturnType<typeof setValues>>[] = [];
        for (const row of request.body.rows)
          prepared.push(await setValues(actor, row.documentId, row.values, access.folder.id));
        let updated = 0;
        await db.$transaction(async (tx) => {
          for (const w of prepared) if ((await write(tx, actor, w)).length) updated++;
        });
        return { updated };
      },
    );

    // --- Ayrıntılar paneli ---

    r.get(
      '/documents/:id/details',
      { schema: { params: idParams, response: { 200: documentDetailsSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const row = await db.document.findUnique({
          where: { id: request.params.id },
          include: documentInclude,
        });
        if (!row || row.deletedAt) throw notFound('File');
        const access = await requireDocumentAccess(db, actor, row.folderId);
        const document = toDocument(row);
        if (!document) throw notFound('File');
        const latestId = document.latestVersion.id;
        const [published, mine, effective, values, issues] = await Promise.all([
          db.markup.count({ where: { versionId: latestId, published: true } }),
          db.markup.count({
            where: { versionId: latestId, published: false, createdById: actor.id },
          }),
          effectiveAttributes(db, row.folderId),
          versionValues(db, latestId),
          issueCounts(db, actor, row.projectId, row.id),
        ]);
        return {
          document,
          path: access.path,
          markups: { published, unpublished: mine },
          issues,
          attributes: effective.map((a) => ({ ...a, value: values[a.id] ?? null })),
          canEditAttributes:
            decideDocumentAction(access.level, row, actor.id, 'editAttributes') === 'ok',
        };
      },
    );
  };
}

/** Dosyaya yerleşik, kişinin görebildiği Issue'ların durum dağılımı */
async function issueCounts(db: PrismaClient, actor: Actor, projectId: string, documentId: string) {
  const access = await issueAccess(db, actor, projectId);
  const rows = await db.record.findMany({
    where: { projectId, tool: 'issues', deletedAt: null, placement: { documentId } },
    include: { participants: true, issue: { select: { typeId: true } } },
  });
  const out: Record<string, number> = {};
  for (const row of rows)
    if (canViewRecord(access.level, issueState(row, access), access.subject))
      out[row.status] = (out[row.status] ?? 0) + 1;
  return out;
}
