import {
  companySchema,
  createCompanySchema,
  createRoleSchema,
  roleSchema,
  searchKey,
  sortByName,
  SYSTEM_ROLES,
} from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PrismaClient } from '@cde/db';
import { getActor } from '../access/access.js';
import { audit } from '../access/audit.js';
import { conflict, forbidden } from '../http/errors.js';
import type { UserStore } from './me.js';

const companySelect = { id: true, name: true, trade: true, address: true } as const;

/**
 * Kurum düzeyi şirket ve rol listeleri (ADR 0010). Her oturum açmış kullanıcı okur (üye eklerken
 * seçilir); eklemek bugün proje açabilenlere (`project-creator`) açık, kurum yönetimi Faz 4'te.
 */
export function directoryRoutes(db: PrismaClient, users: UserStore) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.get(
      '/companies',
      { schema: { response: { 200: z.array(companySchema) } } },
      async (request) => {
        await getActor(request, users);
        return sortByName(await db.company.findMany({ select: companySelect }));
      },
    );

    r.post(
      '/companies',
      { schema: { body: createCompanySchema, response: { 201: companySchema } } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        if (!actor.roles.includes(SYSTEM_ROLES.projectCreator)) throw forbidden();
        const { name, trade, address } = request.body;
        const nameSearch = searchKey(name);
        if (await db.company.findUnique({ where: { nameSearch }, select: { id: true } })) {
          throw conflict(`A company named "${name}" already exists`);
        }
        const company = await db.$transaction(async (tx) => {
          const c = await tx.company.create({
            data: { name, nameSearch, trade: trade || null, address: address || null },
            select: companySelect,
          });
          await audit(tx, {
            projectId: null,
            actorId: actor.id,
            action: 'company.create',
            entityType: 'company',
            entityId: c.id,
            data: { name },
          });
          return c;
        });
        return reply.code(201).send(company);
      },
    );

    r.get('/roles', { schema: { response: { 200: z.array(roleSchema) } } }, async (request) => {
      await getActor(request, users);
      return sortByName(await db.role.findMany({ select: { id: true, name: true } }));
    });

    r.post(
      '/roles',
      { schema: { body: createRoleSchema, response: { 201: roleSchema } } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        if (!actor.roles.includes(SYSTEM_ROLES.projectCreator)) throw forbidden();
        const { name } = request.body;
        const nameSearch = searchKey(name);
        if (await db.role.findUnique({ where: { nameSearch }, select: { id: true } })) {
          throw conflict(`A role named "${name}" already exists`);
        }
        const role = await db.$transaction(async (tx) => {
          const created = await tx.role.create({
            data: { name, nameSearch },
            select: { id: true, name: true },
          });
          await audit(tx, {
            projectId: null,
            actorId: actor.id,
            action: 'role.create',
            entityType: 'role',
            entityId: created.id,
            data: { name },
          });
          return created;
        });
        return reply.code(201).send(role);
      },
    );
  };
}
