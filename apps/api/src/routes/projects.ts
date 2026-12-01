import {
  createProjectSchema,
  projectSchema,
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
import type { PrismaClient, ProjectRole } from '@cde/db';
import { conflict, forbidden, notFound } from '../http/errors.js';
import type { UserStore } from './me.js';

export const ROOT_FOLDER_NAME = 'Proje Dosyaları';

const projectSelect = {
  id: true,
  name: true,
  code: true,
  description: true,
  createdAt: true,
  folders: { where: { parentId: null }, select: { id: true }, take: 1 },
} as const;

function toProject(
  p: {
    id: string;
    name: string;
    code: string;
    description: string | null;
    createdAt: Date;
    folders: { id: string }[];
  },
  myRole: ProjectRole,
): Project {
  const root = p.folders[0];
  if (!root) throw new Error(`Projenin kök klasörü yok: ${p.id}`);
  return {
    id: p.id,
    name: p.name,
    code: p.code,
    description: p.description,
    rootFolderId: root.id,
    myRole,
    createdAt: p.createdAt.toISOString(),
  };
}

export function projectRoutes(db: PrismaClient, users: UserStore) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.get(
      '/projects',
      { schema: { response: { 200: z.array(projectSchema) } } },
      async (request) => {
        const actor = await getActor(request, users);
        const memberships = await db.projectMember.findMany({
          where: { userId: actor.id, project: { archivedAt: null } },
          select: { role: true, project: { select: projectSelect } },
          orderBy: { project: { name: 'asc' } },
        });
        return sortByName(memberships.map((m) => toProject(m.project, m.role)));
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
          throw conflict(`"${code}" kodlu bir proje zaten var`);
        }
        const project = await db.$transaction(async (tx) => {
          const p = await tx.project.create({
            data: {
              name,
              code,
              description: description ?? null,
              createdById: actor.id,
              members: { create: { userId: actor.id, role: 'admin' } },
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
        return reply.code(201).send(toProject(project, 'admin'));
      },
    );

    r.get(
      '/projects/:projectId',
      { schema: { params: z.object({ projectId: z.uuid() }), response: { 200: projectSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const { role } = await requireProjectAccess(
          db,
          actor,
          request.params.projectId,
          'project.read',
        );
        const p = await db.project.findUnique({
          where: { id: request.params.projectId },
          select: projectSelect,
        });
        if (!p) throw notFound('Proje');
        return toProject(p, role);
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
