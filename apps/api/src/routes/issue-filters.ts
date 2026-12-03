// Kayıtlı Issue süzgeçleri (dilim 2.6c; Forma: Saved Filters). Sahibi düzenler; paylaşılanı
// projedeki herkes görür, paylaşmayı ve paylaşılanı düzenlemeyi "Sorunları yönet" ve üstü yapar.
import {
  createSavedFilterSchema,
  issueSavedFilterSchema,
  sortByName,
  toolAtLeast,
  updateSavedFilterSchema,
  type IssueSavedFilter,
} from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '@cde/db';
import { getActor, type Actor } from '../access/access.js';
import { audit } from '../access/audit.js';
import { displayName } from '../access/principals.js';
import { forbidden, notFound } from '../http/errors.js';
import { issueAccess, type IssueAccess } from '../issues/service.js';
import type { UserStore } from './me.js';

const projectParams = z.object({ projectId: z.uuid() });
const idParams = z.object({ id: z.uuid() });
const include = { owner: { select: { id: true, name: true, username: true } } } as const;
type Row = Prisma.IssueSavedFilterGetPayload<{ include: typeof include }>;

const manages = (a: IssueAccess) => toolAtLeast('issues', a.level, 'manage');
const canEdit = (row: { ownerId: string; shared: boolean }, actor: Actor, a: IssueAccess) =>
  row.ownerId === actor.id || (row.shared && manages(a));

function toFilter(row: Row, actor: Actor, a: IssueAccess): IssueSavedFilter {
  return {
    id: row.id,
    name: row.name,
    shared: row.shared,
    query: z.record(z.string(), z.string()).catch({}).parse(row.query),
    owner: { id: row.owner.id, name: displayName(row.owner) },
    canEdit: canEdit(row, actor, a),
  };
}

export function issueFilterRoutes({ db, users }: { db: PrismaClient; users: UserStore }) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    /** Görebildiği süzgeç (kendisinin ya da paylaşılan); değilse 404 */
    const load = async (actor: Actor, id: string) => {
      const row = await db.issueSavedFilter.findUnique({ where: { id }, include });
      if (!row) throw notFound('Süzgeç');
      const access = await issueAccess(db, actor, row.projectId).catch(() => {
        throw notFound('Süzgeç');
      });
      if (row.ownerId !== actor.id && !row.shared) throw notFound('Süzgeç');
      return { row, access };
    };

    r.get(
      '/projects/:projectId/issue-filters',
      { schema: { params: projectParams, response: { 200: z.array(issueSavedFilterSchema) } } },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const access = await issueAccess(db, actor, projectId);
        const rows = await db.issueSavedFilter.findMany({
          where: { projectId, OR: [{ ownerId: actor.id }, { shared: true }] },
          include,
        });
        return sortByName(rows).map((row) => toFilter(row, actor, access));
      },
    );

    r.post(
      '/projects/:projectId/issue-filters',
      {
        schema: {
          params: projectParams,
          body: createSavedFilterSchema,
          response: { 201: issueSavedFilterSchema },
        },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const access = await issueAccess(db, actor, projectId);
        const { name, shared, query } = request.body;
        if (shared && !manages(access)) throw forbidden();
        const row = await db.$transaction(async (tx) => {
          const row = await tx.issueSavedFilter.create({
            data: { projectId, ownerId: actor.id, name, shared, query },
            include,
          });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'issue.filter.create',
            entityType: 'issue_saved_filter',
            entityId: row.id,
            data: { name, shared },
          });
          return row;
        });
        return reply.code(201).send(toFilter(row, actor, access));
      },
    );

    r.patch(
      '/issue-filters/:id',
      {
        schema: {
          params: idParams,
          body: updateSavedFilterSchema,
          response: { 200: issueSavedFilterSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { row, access } = await load(actor, request.params.id);
        const { name, shared, query } = request.body;
        if (!canEdit(row, actor, access)) throw forbidden();
        if (shared === true && !row.shared && !manages(access)) throw forbidden();
        const updated = await db.$transaction(async (tx) => {
          const updated = await tx.issueSavedFilter.update({
            where: { id: row.id },
            data: {
              ...(name !== undefined && { name }),
              ...(shared !== undefined && { shared }),
              ...(query !== undefined && { query }),
            },
            include,
          });
          await audit(tx, {
            projectId: row.projectId,
            actorId: actor.id,
            action: 'issue.filter.update',
            entityType: 'issue_saved_filter',
            entityId: row.id,
            data: { fields: Object.keys(request.body) },
          });
          return updated;
        });
        return toFilter(updated, actor, access);
      },
    );

    r.delete('/issue-filters/:id', { schema: { params: idParams } }, async (request, reply) => {
      const actor = await getActor(request, users);
      const { row, access } = await load(actor, request.params.id);
      if (!canEdit(row, actor, access)) throw forbidden();
      await db.$transaction(async (tx) => {
        await tx.issueSavedFilter.delete({ where: { id: row.id } });
        await audit(tx, {
          projectId: row.projectId,
          actorId: actor.id,
          action: 'issue.filter.delete',
          entityType: 'issue_saved_filter',
          entityId: row.id,
          data: { name: row.name },
        });
      });
      return reply.code(204).send();
    });
  };
}
