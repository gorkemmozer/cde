// Konumlar (dilim 2.11c, ADR 0028): proje ağacı; her üye okur, proje yöneticisi düzenler.
import {
  canProject,
  createLocationSchema,
  importLocationsSchema,
  LOCATION_LIMITS,
  locationDepth,
  locationImportResultSchema,
  locationListSchema,
  locationSchema,
  locationSubtree,
  parseLocationOutline,
  searchKey,
  sortLocations,
  updateLocationSchema,
  type Location,
} from '@cde/shared';
import type { Prisma, PrismaClient } from '@cde/db';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getActor, requireProjectAccess, type Actor } from '../access/access.js';
import { audit } from '../access/audit.js';
import { conflict, HttpError, notFound } from '../http/errors.js';
import type { UserStore } from './me.js';

type Db = PrismaClient | Prisma.TransactionClient;
const badRequest = (code: string, message: string) => new HttpError(400, code, message);
const projectParams = z.object({ projectId: z.uuid() });
const idParams = z.object({ id: z.uuid() });
const select = { id: true, parentId: true, name: true, position: true } as const;

export const loadLocations = (db: Db, projectId: string): Promise<Location[]> =>
  db.location.findMany({ where: { projectId }, select });

/** Alt ağacın en derin düzeyi (kendisi = 1) */
function subtreeHeight(id: string, items: readonly Location[]): number {
  const kids = items.filter((l) => l.parentId === id);
  return 1 + Math.max(0, ...kids.map((k) => subtreeHeight(k.id, items)));
}

export function locationRoutes({ db, users }: { db: PrismaClient; users: UserStore }) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    const loadOne = async (actor: Actor, id: string) => {
      const row = await db.location.findUnique({ where: { id } });
      if (!row) throw notFound('Location');
      await requireProjectAccess(db, actor, row.projectId, 'project.read').catch(() => {
        throw notFound('Location');
      });
      await requireProjectAccess(db, actor, row.projectId, 'project.manage');
      return row;
    };

    r.get(
      '/projects/:projectId/locations',
      { schema: { params: projectParams, response: { 200: locationListSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const subject = await requireProjectAccess(db, actor, projectId, 'project.read');
        return {
          items: sortLocations(await loadLocations(db, projectId)),
          canManage: canProject(subject, 'project.manage'),
        };
      },
    );

    r.post(
      '/projects/:projectId/locations',
      {
        schema: {
          params: projectParams,
          body: createLocationSchema,
          response: { 201: locationSchema },
        },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        await requireProjectAccess(db, actor, projectId, 'project.manage');
        const { parentId, name } = request.body;
        const created = await db.$transaction(async (tx) => {
          // Aynı projede eşzamanlı ekleme sırayı/sınırı bozmasın
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`locations:${projectId}`}))`;
          const items = await loadLocations(tx, projectId);
          if (items.length >= LOCATION_LIMITS.nodes)
            throw badRequest('too_many_locations', `At most ${LOCATION_LIMITS.nodes} locations`);
          if (parentId) {
            if (!items.some((l) => l.id === parentId))
              throw badRequest('invalid_parent', 'Parent location not found');
            if (locationDepth(parentId, items) >= LOCATION_LIMITS.depth)
              throw badRequest('too_deep', `At most ${LOCATION_LIMITS.depth} levels`);
          }
          const siblings = items.filter((l) => l.parentId === parentId);
          if (siblings.some((l) => searchKey(l.name) === searchKey(name)))
            throw conflict(`A location named "${name}" already exists`);
          const row = await tx.location.create({
            data: {
              projectId,
              parentId,
              name,
              nameSearch: searchKey(name),
              position: Math.max(-1, ...siblings.map((l) => l.position)) + 1,
            },
            select,
          });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'location.create',
            entityType: 'location',
            entityId: row.id,
            data: { name, parentId },
          });
          return row;
        });
        return reply.code(201).send(created);
      },
    );

    r.patch(
      '/locations/:id',
      {
        schema: { params: idParams, body: updateLocationSchema, response: { 200: locationSchema } },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const row = await loadOne(actor, request.params.id);
        const b = request.body;
        return db.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`locations:${row.projectId}`}))`;
          const items = await loadLocations(tx, row.projectId);
          const parentId = b.parentId === undefined ? row.parentId : b.parentId;
          if (b.parentId !== undefined && b.parentId !== null) {
            if (!items.some((l) => l.id === b.parentId))
              throw badRequest('invalid_parent', 'Parent location not found');
            if (locationSubtree(row.id, items).has(b.parentId))
              throw badRequest('invalid_parent', 'A location cannot be moved under itself');
            if (
              locationDepth(b.parentId, items) + subtreeHeight(row.id, items) >
              LOCATION_LIMITS.depth
            )
              throw badRequest('too_deep', `At most ${LOCATION_LIMITS.depth} levels`);
          }
          const name = b.name ?? row.name;
          const siblings = items.filter((l) => l.parentId === parentId && l.id !== row.id);
          if (siblings.some((l) => searchKey(l.name) === searchKey(name)))
            throw conflict(`A location named "${name}" already exists`);
          // Kardeşleri yeniden numarala: istenen sıraya (yoksa sona / yerinde) yerleştir
          const ordered = [...siblings].sort((a, c) => a.position - c.position);
          const at =
            b.position !== undefined
              ? Math.min(b.position, ordered.length)
              : parentId === row.parentId
                ? Math.min(ordered.filter((l) => l.position < row.position).length, ordered.length)
                : ordered.length;
          ordered.splice(at, 0, { ...row, parentId });
          for (const [i, l] of ordered.entries())
            if (l.id !== row.id && l.position !== i)
              await tx.location.update({ where: { id: l.id }, data: { position: i } });
          const updated = await tx.location.update({
            where: { id: row.id },
            data: { name, nameSearch: searchKey(name), parentId, position: at },
            select,
          });
          await audit(tx, {
            projectId: row.projectId,
            actorId: actor.id,
            action: 'location.update',
            entityType: 'location',
            entityId: row.id,
            data: { ...(b.name && { from: row.name, to: name }), fields: Object.keys(b) },
          });
          return updated;
        });
      },
    );

    r.delete('/locations/:id', { schema: { params: idParams } }, async (request, reply) => {
      const actor = await getActor(request, users);
      const row = await loadOne(actor, request.params.id);
      await db.$transaction(async (tx) => {
        const items = await loadLocations(tx, row.projectId);
        const ids = [...locationSubtree(row.id, items)];
        // Silinmemiş ya da silinmiş Issue/RFI'lar konumu kullanıyorsa silinmez (kayıt bozulmasın)
        const used = await tx.issue.count({ where: { locationId: { in: ids } } });
        if (used)
          throw conflict(
            `The location (or a sub-location) is used in ${used} ${used === 1 ? 'Issue' : 'Issues'}; it cannot be deleted`,
          );
        const rfis = await tx.rfi.count({ where: { locationId: { in: ids } } });
        if (rfis)
          throw conflict(
            `The location (or a sub-location) is used in ${rfis} ${rfis === 1 ? 'RFI' : 'RFIs'}; it cannot be deleted`,
          );
        await tx.location.delete({ where: { id: row.id } });
        await audit(tx, {
          projectId: row.projectId,
          actorId: actor.id,
          action: 'location.delete',
          entityType: 'location',
          entityId: row.id,
          data: { name: row.name, count: ids.length },
        });
      });
      return reply.code(204).send();
    });

    // İçe aktarma: var olan yollar korunur, eksik düğümler eklenir (birleştirme)
    r.post(
      '/projects/:projectId/locations/import',
      {
        schema: {
          params: projectParams,
          body: importLocationsSchema,
          response: { 200: locationImportResultSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        await requireProjectAccess(db, actor, projectId, 'project.manage');
        const { paths, errors } = parseLocationOutline(request.body.text);
        if (errors.length) throw badRequest('invalid_import', errors.slice(0, 10).join('; '));
        if (!paths.length) throw badRequest('invalid_import', 'There are no locations to import');
        return db.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`locations:${projectId}`}))`;
          const items = await loadLocations(tx, projectId);
          const keyOf = (parentId: string | null, name: string) => `${parentId}|${searchKey(name)}`;
          const index = new Map(items.map((l) => [keyOf(l.parentId, l.name), l]));
          const nextPos = new Map<string | null, number>();
          for (const l of items)
            nextPos.set(l.parentId, Math.max(nextPos.get(l.parentId) ?? 0, l.position + 1));
          let created = 0;
          const seen = new Set<string>();
          for (const path of paths) {
            let parentId = null as string | null;
            for (const name of path) {
              const k = keyOf(parentId, name);
              let node = index.get(k);
              if (!node) {
                if (items.length + created >= LOCATION_LIMITS.nodes)
                  throw badRequest(
                    'too_many_locations',
                    `At most ${LOCATION_LIMITS.nodes} locations`,
                  );
                const position: number = nextPos.get(parentId) ?? 0;
                nextPos.set(parentId, position + 1);
                node = await tx.location.create({
                  data: { projectId, parentId, name, nameSearch: searchKey(name), position },
                  select,
                });
                index.set(k, node);
                created++;
              }
              seen.add(node.id);
              parentId = node.id;
            }
          }
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'location.import',
            entityType: 'project',
            entityId: projectId,
            data: { created, lines: paths.length },
          });
          return { created, existing: seen.size - created };
        });
      },
    );
  };
}
