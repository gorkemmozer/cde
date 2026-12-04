import {
  canPlaceStamp,
  markupShapeSchema,
  type MarkupShape,
  canCreateMarkup,
  canMarkup,
  createMarkupSchema,
  isBrowserViewable,
  markupListSchema,
  markupSchema,
  updateMarkupSchema,
  type MarkupAction,
  type MarkupList,
} from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PrismaClient } from '@cde/db';
import { getActor, requireDocumentAccess, type Actor } from '../access/access.js';
import { audit } from '../access/audit.js';
import { forbidden, HttpError, notFound } from '../http/errors.js';
import { issueVisibility, markupInclude, markupState, toMarkup } from '../markups/service.js';
import type { UserStore } from './me.js';

const idParams = z.object({ id: z.uuid() });

/** Damga taşıması: içerik aynı, kutu boyutu aynı (yalnızca öteleme) */
export function sameStampMove(prev: MarkupShape, next: MarkupShape) {
  if (prev.kind !== 'stamp' || next.kind !== 'stamp') return false;
  if (JSON.stringify(prev.stamp) !== JSON.stringify(next.stamp)) return false;
  const size = (s: MarkupShape) => {
    const [[x1, y1], [x2, y2]] = s.points as [[number, number], [number, number]];
    return [Math.abs(x2 - x1), Math.abs(y2 - y1)];
  };
  const [a, b] = [size(prev), size(next)];
  return Math.abs((a[0] ?? 0) - (b[0] ?? 0)) < 1e-6 && Math.abs((a[1] ?? 0) - (b[1] ?? 0)) < 1e-6;
}

/** 2B işaretlemeler (dilim 2.5); erişim dosyanın klasör seviyesiyle (`canMarkup`) */
export function markupRoutes(db: PrismaClient, users: UserStore) {
  /** Sürümün dosyası görünür olmalı (yoksa 404) ve PDF olmalı */
  async function loadVersion(actor: Actor, versionId: string) {
    const version = await db.version.findUnique({
      where: { id: versionId },
      include: {
        document: {
          select: { id: true, name: true, projectId: true, folderId: true, deletedAt: true },
        },
      },
    });
    if (!version || version.document.deletedAt) throw notFound('Sürüm');
    const access = await requireDocumentAccess(db, actor, version.document.folderId);
    return { version, document: version.document, level: access.level };
  }

  /** Görünmeyen (başkasının yayımlanmamış) işaretleme 404; görünen ama yetki yetmeyen 403 */
  async function loadMarkup(actor: Actor, id: string, action: MarkupAction) {
    const row = await db.markup.findUnique({
      where: { id },
      include: {
        ...markupInclude,
        document: { select: { projectId: true, folderId: true, deletedAt: true } },
      },
    });
    // Silinen Issue'nun işaretlemesi Issue ile birlikte gizlenir, geri yüklenince döner (2.6b)
    if (!row || row.document.deletedAt || row.issue?.deletedAt) throw notFound('İşaretleme');
    const access = await requireDocumentAccess(db, actor, row.document.folderId);
    const state = markupState(row, actor.id);
    if (!canMarkup(access.level, state, 'view')) throw notFound('İşaretleme');
    if (!canMarkup(access.level, state, action)) throw forbidden();
    return { row, level: access.level, projectId: row.document.projectId };
  }

  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.get(
      '/versions/:id/markups',
      { schema: { params: idParams, response: { 200: markupListSchema } } },
      async (request): Promise<MarkupList> => {
        const actor = await getActor(request, users);
        const { version, level } = await loadVersion(actor, request.params.id);
        const rows = await db.markup.findMany({
          where: {
            versionId: version.id,
            OR: [{ published: true }, { createdById: actor.id }],
            NOT: { issue: { is: { deletedAt: { not: null } } } },
          },
          include: markupInclude,
          orderBy: { createdAt: 'asc' },
        });
        const visible = rows.filter((m) => canMarkup(level, markupState(m, actor.id), 'view'));
        const canSeeIssue = await issueVisibility(db, actor, version.document.projectId, visible);
        return {
          items: visible.map((m) => toMarkup(m, level, actor.id, canSeeIssue)),
          canCreate: canCreateMarkup(level) && isBrowserViewable(version.document.name),
          canStamp: canPlaceStamp(level) && isBrowserViewable(version.document.name),
        };
      },
    );

    r.post(
      '/versions/:id/markups',
      { schema: { params: idParams, body: createMarkupSchema, response: { 201: markupSchema } } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { version, document, level } = await loadVersion(actor, request.params.id);
        if (!canCreateMarkup(level)) throw forbidden();
        if (!isBrowserViewable(document.name))
          throw new HttpError(400, 'not_markable', 'Bu dosya türünde işaretleme yapılamaz');
        const { page, shape, style } = request.body;
        // Damga yalnızca şablondan, sunucuda çözülerek oluşur (`POST /versions/:id/stamps`)
        if (shape.kind === 'stamp')
          throw new HttpError(400, 'stamp_via_template', 'Damga şablondan yerleştirilir');
        const row = await db.$transaction(async (tx) => {
          const created = await tx.markup.create({
            data: {
              documentId: document.id,
              versionId: version.id,
              page,
              kind: shape.kind,
              shape,
              style,
              createdById: actor.id,
            },
            include: markupInclude,
          });
          await audit(tx, {
            projectId: document.projectId,
            actorId: actor.id,
            action: 'markup.create',
            entityType: 'markup',
            entityId: created.id,
            data: { documentId: document.id, versionId: version.id, page, kind: shape.kind },
          });
          return created;
        });
        return reply.code(201).send(toMarkup(row, level, actor.id));
      },
    );

    r.patch(
      '/markups/:id',
      { schema: { params: idParams, body: updateMarkupSchema, response: { 200: markupSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const { shape, style, published } = request.body;
        const changesContent = shape !== undefined || style !== undefined;
        const { row, level, projectId } = await loadMarkup(actor, request.params.id, 'view');
        const toggles = published !== undefined && published !== row.published;
        // İçerik düzenleme ve yayım ayrı yetkiler; ikisi birden istenirse ikisi de denetlenir
        const state = markupState(row, actor.id);
        if (changesContent && !canMarkup(level, state, 'edit')) throw forbidden();
        if (toggles && !canMarkup(level, state, published ? 'publish' : 'unpublish'))
          throw forbidden();
        if (shape && shape.kind !== row.kind)
          throw new HttpError(400, 'kind_mismatch', 'İşaretlemenin türü değiştirilemez');
        // Damga (2.10e): içerik ve stil değişmez, yayımdan kaldırılmaz; yalnızca taşınır
        if (row.kind === 'stamp') {
          const prev = markupShapeSchema.parse(row.shape);
          if (style !== undefined || published === false || !shape || !sameStampMove(prev, shape))
            throw new HttpError(
              400,
              'stamp_immutable',
              'Damganın içeriği değiştirilemez; yalnızca taşınabilir',
            );
        }
        const updated = await db.$transaction(async (tx) => {
          const next = await tx.markup.update({
            where: { id: row.id },
            data: {
              ...(shape ? { shape } : {}),
              ...(style ? { style } : {}),
              ...(toggles ? { published } : {}),
            },
            include: markupInclude,
          });
          const entry = { projectId, actorId: actor.id, entityType: 'markup', entityId: row.id };
          if (changesContent)
            await audit(tx, {
              ...entry,
              action: 'markup.update',
              data: { shape: shape !== undefined, style: style !== undefined },
            });
          if (toggles)
            await audit(tx, {
              ...entry,
              action: published ? 'markup.publish' : 'markup.unpublish',
            });
          return next;
        });
        const canSeeIssue = await issueVisibility(db, actor, projectId, [updated]);
        return toMarkup(updated, level, actor.id, canSeeIssue);
      },
    );

    r.delete('/markups/:id', { schema: { params: idParams } }, async (request, reply) => {
      const actor = await getActor(request, users);
      const { row, projectId } = await loadMarkup(actor, request.params.id, 'delete');
      await db.$transaction(async (tx) => {
        await tx.markup.delete({ where: { id: row.id } });
        await audit(tx, {
          projectId,
          actorId: actor.id,
          action: 'markup.delete',
          entityType: 'markup',
          entityId: row.id,
          data: {
            versionId: row.versionId,
            page: row.page,
            kind: row.kind,
            published: row.published,
          },
        });
      });
      return reply.code(204).send();
    });
  };
}
