import { randomUUID } from 'node:crypto';
import {
  createProjectSchema,
  datesInOrder,
  PROJECT_IMAGE_MAX_BYTES,
  PROJECT_IMAGE_TYPES,
  projectSchema,
  projectTypeSchema,
  sniffImageType,
  updateProjectSchema,
  uploadProjectImageSchema,
  searchKey,
  sortByName,
  SYSTEM_ROLES,
  type Project,
} from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getActor, requireProjectAccess } from '../access/access.js';
import { audit } from '../access/audit.js';
import { Prisma, type PrismaClient } from '@cde/db';
import { conflict, forbidden, HttpError, notFound } from '../http/errors.js';
import { PRESIGN_TTL_SECONDS, type FileStorage } from '../infra/storage.js';
import type { UserStore } from './me.js';

export const ROOT_FOLDER_NAME = 'Project Files';

const projectSelect = {
  id: true,
  name: true,
  code: true,
  description: true,
  createdAt: true,
  type: true,
  addressLine: true,
  city: true,
  region: true,
  postalCode: true,
  country: true,
  timeZone: true,
  startDate: true,
  endDate: true,
  imageUpdatedAt: true,
  emailNotifications: true,
  folders: { where: { parentId: null }, select: { id: true }, take: 1 },
} as const;

type ProjectRow = Prisma.ProjectGetPayload<{ select: typeof projectSelect }>;
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

function toProject(p: ProjectRow, isAdmin: boolean): Project {
  const root = p.folders[0];
  if (!root) throw new Error(`Project has no root folder: ${p.id}`);
  const type = projectTypeSchema.safeParse(p.type);
  return {
    id: p.id,
    name: p.name,
    code: p.code,
    description: p.description,
    rootFolderId: root.id,
    isAdmin,
    createdAt: p.createdAt.toISOString(),
    type: type.success ? type.data : null,
    address: {
      line: p.addressLine,
      city: p.city,
      region: p.region,
      postalCode: p.postalCode,
      country: p.country,
    },
    timeZone: p.timeZone,
    startDate: day(p.startDate),
    endDate: day(p.endDate),
    imageUpdatedAt: p.imageUpdatedAt?.toISOString() ?? null,
    emailNotifications: p.emailNotifications,
  };
}

export function projectRoutes(db: PrismaClient, users: UserStore, storage: FileStorage) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.get(
      '/projects',
      { schema: { response: { 200: z.array(projectSchema) } } },
      async (request) => {
        const actor = await getActor(request, users);
        const memberships = await db.projectMember.findMany({
          where: { userId: actor.id, project: { archivedAt: null } },
          select: { isAdmin: true, project: { select: projectSelect } },
          orderBy: { project: { name: 'asc' } },
        });
        return sortByName(memberships.map((m) => toProject(m.project, m.isAdmin)));
      },
    );

    r.post(
      '/projects',
      { schema: { body: createProjectSchema, response: { 201: projectSchema } } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        if (!actor.roles.includes(SYSTEM_ROLES.projectCreator)) throw forbidden();
        const { name, code, description } = request.body;

        if (await db.project.findUnique({ where: { code }, select: { id: true } })) {
          throw conflict(`A project with the code "${code}" already exists`);
        }
        const project = await db.$transaction(async (tx) => {
          const p = await tx.project.create({
            data: {
              name,
              code,
              description: description ?? null,
              createdById: actor.id,
              members: { create: { userId: actor.id, isAdmin: true } },
              folders: {
                create: {
                  name: ROOT_FOLDER_NAME,
                  nameSearch: searchKey(ROOT_FOLDER_NAME),
                  createdById: actor.id,
                },
              },
            },
            select: projectSelect,
          });
          await audit(tx, {
            projectId: p.id,
            actorId: actor.id,
            action: 'project.create',
            entityType: 'project',
            entityId: p.id,
            data: { name, code },
          });
          return p;
        });
        return reply.code(201).send(toProject(project, true));
      },
    );

    r.get(
      '/projects/:projectId',
      { schema: { params: z.object({ projectId: z.uuid() }), response: { 200: projectSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const { isAdmin } = await requireProjectAccess(
          db,
          actor,
          request.params.projectId,
          'project.read',
        );
        const p = await db.project.findUnique({
          where: { id: request.params.projectId },
          select: projectSelect,
        });
        if (!p) throw notFound('Project');
        return toProject(p, isAdmin);
      },
    );

    const params = z.object({ projectId: z.uuid() });

    // Proje ayarları (2.11b): yalnızca proje yöneticisi; verilmeyen alan değişmez
    r.patch(
      '/projects/:projectId',
      { schema: { params, body: updateProjectSchema, response: { 200: projectSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        await requireProjectAccess(db, actor, projectId, 'project.manage');
        const b = request.body;
        const current = await db.project.findUniqueOrThrow({
          where: { id: projectId },
          select: { startDate: true, endDate: true },
        });
        const start = b.startDate !== undefined ? b.startDate : day(current.startDate);
        const end = b.endDate !== undefined ? b.endDate : day(current.endDate);
        if (!datesInOrder(start, end))
          throw new HttpError(400, 'invalid_dates', 'The start date cannot be after the end date');
        const date = (v: string | null) => (v ? new Date(`${v}T00:00:00Z`) : null);
        try {
          const p = await db.$transaction(async (tx) => {
            const updated = await tx.project.update({
              where: { id: projectId },
              data: {
                ...(b.name !== undefined ? { name: b.name } : {}),
                ...(b.code !== undefined ? { code: b.code } : {}),
                ...(b.description !== undefined ? { description: b.description || null } : {}),
                ...(b.type !== undefined ? { type: b.type } : {}),
                ...(b.address !== undefined
                  ? {
                      addressLine: b.address.line || null,
                      city: b.address.city || null,
                      region: b.address.region || null,
                      postalCode: b.address.postalCode || null,
                      country: b.address.country || null,
                    }
                  : {}),
                ...(b.timeZone !== undefined ? { timeZone: b.timeZone } : {}),
                ...(b.startDate !== undefined ? { startDate: date(b.startDate) } : {}),
                ...(b.endDate !== undefined ? { endDate: date(b.endDate) } : {}),
                ...(b.emailNotifications !== undefined
                  ? { emailNotifications: b.emailNotifications }
                  : {}),
              },
              select: projectSelect,
            });
            await audit(tx, {
              projectId,
              actorId: actor.id,
              action: 'project.update',
              entityType: 'project',
              entityId: projectId,
              data: { fields: Object.keys(b) },
            });
            return updated;
          });
          return toProject(p, true);
        } catch (err) {
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
            throw conflict(`A project with the code "${b.code ?? ''}" already exists`);
          throw err;
        }
      },
    );

    // Proje görseli: küçük dosya, base64 JSON (tür baytlardan anlaşılır; istemciye güvenilmez)
    r.put(
      '/projects/:projectId/image',
      {
        bodyLimit: Math.ceil(PROJECT_IMAGE_MAX_BYTES * 1.4) + 1024,
        schema: { params, body: uploadProjectImageSchema, response: { 200: projectSchema } },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        await requireProjectAccess(db, actor, projectId, 'project.manage');
        const bytes = new Uint8Array(Buffer.from(request.body.data, 'base64'));
        if (bytes.length === 0 || bytes.length > PROJECT_IMAGE_MAX_BYTES)
          throw new HttpError(400, 'invalid_image', 'The image can be at most 2 MB');
        const type = sniffImageType(bytes);
        if (!type) throw new HttpError(400, 'invalid_image', 'The image must be PNG, JPEG or WebP');
        const key = `projects/${projectId}/image-${randomUUID()}.${PROJECT_IMAGE_TYPES[type]}`;
        await storage.put(key, bytes, type);
        const prev = await db.project.findUniqueOrThrow({
          where: { id: projectId },
          select: { imageKey: true },
        });
        const p = await db.$transaction(async (tx) => {
          const updated = await tx.project.update({
            where: { id: projectId },
            data: { imageKey: key, imageUpdatedAt: new Date() },
            select: projectSelect,
          });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'project.update',
            entityType: 'project',
            entityId: projectId,
            data: { fields: ['image'], bytes: bytes.length },
          });
          return updated;
        });
        if (prev.imageKey) await storage.delete(prev.imageKey).catch(() => undefined);
        return toProject(p, true);
      },
    );

    r.delete('/projects/:projectId/image', { schema: { params } }, async (request, reply) => {
      const actor = await getActor(request, users);
      const { projectId } = request.params;
      await requireProjectAccess(db, actor, projectId, 'project.manage');
      const prev = await db.project.findUniqueOrThrow({
        where: { id: projectId },
        select: { imageKey: true },
      });
      if (!prev.imageKey) throw notFound('Project image');
      await db.$transaction(async (tx) => {
        await tx.project.update({
          where: { id: projectId },
          data: { imageKey: null, imageUpdatedAt: null },
        });
        await audit(tx, {
          projectId,
          actorId: actor.id,
          action: 'project.update',
          entityType: 'project',
          entityId: projectId,
          data: { fields: ['image'], removed: true },
        });
      });
      await storage.delete(prev.imageKey).catch(() => undefined);
      return reply.code(204).send();
    });

    r.get(
      '/projects/:projectId/image-url',
      {
        schema: {
          params,
          response: { 200: z.object({ url: z.string(), expiresInSeconds: z.number() }) },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        await requireProjectAccess(db, actor, projectId, 'project.read');
        const p = await db.project.findUniqueOrThrow({
          where: { id: projectId },
          select: { imageKey: true },
        });
        if (!p.imageKey) throw notFound('Project image');
        // Anahtarın uzantısı içerik türünü belirler (presign yanıt türünü sabitler)
        const ext = p.imageKey.slice(p.imageKey.lastIndexOf('.') + 1);
        return {
          url: await storage.presignView(p.imageKey, `project.${ext}`),
          expiresInSeconds: PRESIGN_TTL_SECONDS,
        };
      },
    );

    // Arşivleme: proje listeden ve erişimden kalkar; veri ve işlem kaydı korunur.
    r.delete(
      '/projects/:projectId',
      { schema: { params: z.object({ projectId: z.uuid() }) } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        await requireProjectAccess(db, actor, projectId, 'project.manage');
        await db.$transaction(async (tx) => {
          await tx.project.update({ where: { id: projectId }, data: { archivedAt: new Date() } });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'project.archive',
            entityType: 'project',
            entityId: projectId,
          });
        });
        return reply.code(204).send();
      },
    );
  };
}
