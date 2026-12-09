// Damgalar (dilim 2.10e, ADR 0024; Forma: Work with Stamps). Şablonlar proje düzeyinde; yerleştirilen
// damga `kind: 'stamp'` işaretlemesidir: içerik burada çözülür (şirket, onaylayan ve zaman sunucuda),
// yayımlanmış oluşur, sonradan yalnızca taşınabilir.
import {
  approverLine,
  canPlaceStamp,
  createStampTemplateSchema,
  isBrowserViewable,
  markupSchema,
  placeStampSchema,
  searchKey,
  sortByName,
  STAMP_FONT_SIZE,
  stampElementsSchema,
  stampStyleSchema,
  stampTemplateListSchema,
  stampTemplateSchema,
  updateStampTemplateSchema,
  type StampContent,
  type StampTemplate,
  type Subject,
} from '@cde/shared';
import type { Prisma, PrismaClient } from '@cde/db';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  getActor,
  projectFolderLevels,
  requireDocumentAccess,
  requireProjectAccess,
  type Actor,
} from '../access/access.js';
import { audit } from '../access/audit.js';
import { displayName } from '../access/principals.js';
import { forbidden, HttpError, notFound } from '../http/errors.js';
import { markupInclude, toMarkup } from '../markups/service.js';
import type { UserStore } from './me.js';

const idParams = z.object({ id: z.uuid() });
const projectParams = z.object({ projectId: z.uuid() });
const userName = { select: { id: true, name: true, username: true } } as const;

type TemplateRow = Prisma.StampTemplateGetPayload<{ include: { createdBy: typeof userName } }>;

const toTemplate = (row: TemplateRow, actorId: string, subject: Subject): StampTemplate => ({
  id: row.id,
  name: row.name,
  elements: stampElementsSchema.parse(row.elements),
  style: stampStyleSchema.parse(row.style),
  createdBy: { id: row.createdBy.id, name: displayName(row.createdBy) },
  updatedAt: row.updatedAt.toISOString(),
  can: { edit: row.createdById === actorId || subject.isAdmin },
});

export function stampRoutes({ db, users }: { db: PrismaClient; users: UserStore }) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    /** Şablon oluşturabilir mi: proje yöneticisi ya da Yükle seviyesinde görünür bir klasörü olan */
    const canCreateTemplate = async (projectId: string, subject: Subject) => {
      if (subject.isAdmin) return true;
      const access = await projectFolderLevels(db, projectId, subject);
      return [...access.levels].some(([id, l]) => !access.hidden.has(id) && canPlaceStamp(l));
    };

    const loadTemplate = async (actor: Actor, id: string) => {
      const row = await db.stampTemplate.findUnique({
        where: { id },
        include: { createdBy: userName },
      });
      if (!row) throw notFound('Stamp template');
      const subject = await requireProjectAccess(db, actor, row.projectId, 'project.read').catch(
        () => {
          throw notFound('Stamp template');
        },
      );
      return { row, subject };
    };

    r.get(
      '/projects/:projectId/stamp-templates',
      { schema: { params: projectParams, response: { 200: stampTemplateListSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const subject = await requireProjectAccess(db, actor, projectId, 'project.read');
        const rows = await db.stampTemplate.findMany({
          where: { projectId },
          include: { createdBy: userName },
        });
        return {
          items: sortByName(rows).map((t) => toTemplate(t, actor.id, subject)),
          canCreate: await canCreateTemplate(projectId, subject),
        };
      },
    );

    r.post(
      '/projects/:projectId/stamp-templates',
      {
        schema: {
          params: projectParams,
          body: createStampTemplateSchema,
          response: { 201: stampTemplateSchema },
        },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const subject = await requireProjectAccess(db, actor, projectId, 'project.read');
        if (!(await canCreateTemplate(projectId, subject))) throw forbidden();
        const { name, elements, style } = request.body;
        const row = await db.$transaction(async (tx) => {
          const created = await tx.stampTemplate.create({
            data: {
              projectId,
              name,
              nameSearch: searchKey(name),
              elements,
              style,
              createdById: actor.id,
            },
            include: { createdBy: userName },
          });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'stamp_template.create',
            entityType: 'stamp_template',
            entityId: created.id,
            data: { name },
          });
          return created;
        });
        return reply.code(201).send(toTemplate(row, actor.id, subject));
      },
    );

    r.patch(
      '/stamp-templates/:id',
      {
        schema: {
          params: idParams,
          body: updateStampTemplateSchema,
          response: { 200: stampTemplateSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { row, subject } = await loadTemplate(actor, request.params.id);
        // Yalnızca oluşturan ve proje yöneticisi (Forma)
        if (row.createdById !== actor.id && !subject.isAdmin) throw forbidden();
        const { name, elements, style } = request.body;
        const updated = await db.$transaction(async (tx) => {
          const next = await tx.stampTemplate.update({
            where: { id: row.id },
            data: {
              ...(name !== undefined ? { name, nameSearch: searchKey(name) } : {}),
              ...(elements !== undefined ? { elements } : {}),
              ...(style !== undefined ? { style } : {}),
            },
            include: { createdBy: userName },
          });
          await audit(tx, {
            projectId: row.projectId,
            actorId: actor.id,
            action: 'stamp_template.update',
            entityType: 'stamp_template',
            entityId: row.id,
            data: { fields: Object.keys(request.body) },
          });
          return next;
        });
        return toTemplate(updated, actor.id, subject);
      },
    );

    r.delete('/stamp-templates/:id', { schema: { params: idParams } }, async (request, reply) => {
      const actor = await getActor(request, users);
      const { row, subject } = await loadTemplate(actor, request.params.id);
      if (row.createdById !== actor.id && !subject.isAdmin) throw forbidden();
      // Yerleştirilmiş damgalar etkilenmez: içerikleri işaretlemede dondurulmuştur
      await db.$transaction(async (tx) => {
        await tx.stampTemplate.delete({ where: { id: row.id } });
        await audit(tx, {
          projectId: row.projectId,
          actorId: actor.id,
          action: 'stamp_template.delete',
          entityType: 'stamp_template',
          entityId: row.id,
          data: { name: row.name },
        });
      });
      return reply.code(204).send();
    });

    // --- Yerleştirme ---

    r.post(
      '/versions/:id/stamps',
      { schema: { params: idParams, body: placeStampSchema, response: { 201: markupSchema } } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const version = await db.version.findUnique({
          where: { id: request.params.id },
          include: {
            document: {
              select: { id: true, name: true, projectId: true, folderId: true, deletedAt: true },
            },
          },
        });
        if (!version || version.document.deletedAt) throw notFound('Version');
        const { level } = await requireDocumentAccess(db, actor, version.document.folderId);
        if (!canPlaceStamp(level)) throw forbidden();
        if (!isBrowserViewable(version.document.name))
          throw new HttpError(400, 'not_markable', 'This file type cannot be marked up');
        const body = request.body;
        const template = await db.stampTemplate.findUnique({ where: { id: body.templateId } });
        if (!template || template.projectId !== version.document.projectId)
          throw new HttpError(400, 'invalid_template', 'Stamp template not found');
        const elements = stampElementsSchema.parse(template.elements);

        const [member, user, project] = await Promise.all([
          db.projectMember.findUnique({
            where: {
              projectId_userId: { projectId: version.document.projectId, userId: actor.id },
            },
            select: { company: { select: { name: true } } },
          }),
          db.user.findUniqueOrThrow({
            where: { id: actor.id },
            select: { name: true, username: true },
          }),
          db.project.findUniqueOrThrow({
            where: { id: version.document.projectId },
            select: { timeZone: true },
          }),
        ]);
        const now = new Date();
        // Şablonda dolu metin sabittir; boşsa yerleştiren doldurur (Forma)
        const lines = elements.map((e) => {
          switch (e.type) {
            case 'company':
              return { type: e.type, value: member?.company?.name ?? '' };
            case 'title':
              return { type: e.type, value: e.text };
            case 'status': {
              if (body.status !== null && !e.options.includes(body.status))
                throw new HttpError(
                  400,
                  'invalid_status',
                  'The approval status is not in the template',
                );
              return { type: e.type, value: body.status ?? '' };
            }
            case 'comments':
              return { type: e.type, value: e.text || (body.comments ?? '') };
            case 'approver':
              return {
                type: e.type,
                value: approverLine(displayName(user), now, project.timeZone),
              };
            case 'legal':
              return { type: e.type, value: e.text || (body.legal ?? '') };
          }
        });
        const style = body.style ?? stampStyleSchema.parse(template.style);
        const stamp: StampContent = { template: template.name, lines, style };
        const shape = { kind: 'stamp' as const, points: body.points, stamp };

        const row = await db.$transaction(async (tx) => {
          const created = await tx.markup.create({
            data: {
              documentId: version.document.id,
              versionId: version.id,
              page: body.page,
              kind: 'stamp',
              shape,
              style: {
                stroke: style.color,
                width: Math.max(0.05, style.borderWidth),
                fill: null,
                fontSize: STAMP_FONT_SIZE,
              },
              // Damgalar yayımlanmış oluşur (Forma)
              published: true,
              createdById: actor.id,
            },
            include: markupInclude,
          });
          await audit(tx, {
            projectId: version.document.projectId,
            actorId: actor.id,
            action: 'markup.create',
            entityType: 'markup',
            entityId: created.id,
            data: {
              documentId: version.document.id,
              versionId: version.id,
              page: body.page,
              kind: 'stamp',
              template: template.name,
            },
          });
          return created;
        });
        return reply.code(201).send(toMarkup(row, level, actor.id));
      },
    );
  };
}
