import {
  createFolderSchema,
  folderContentsSchema,
  folderSchema,
  searchKey,
  sortByName,
  type Folder,
  type ProjectRole,
} from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getActor, requireFolderAccess } from '../access/access.js';
import { audit } from '../access/audit.js';
import type { PrismaClient } from '@cde/db';
import { documentInclude, toDocument } from '../files/mapping.js';
import { conflict } from '../http/errors.js';
import type { UserStore } from './me.js';

function toFolder(
  f: { id: string; parentId: string | null; name: string; createdAt: Date },
  myRole: ProjectRole,
): Folder {
  return {
    id: f.id,
    parentId: f.parentId,
    name: f.name,
    myRole,
    createdAt: f.createdAt.toISOString(),
  };
}

export function folderRoutes(db: PrismaClient, users: UserStore) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.get(
      '/folders/:folderId',
      {
        schema: {
          params: z.object({ folderId: z.uuid() }),
          response: { 200: folderContentsSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const access = await requireFolderAccess(db, actor, request.params.folderId, 'folder.read');
        // Türkçe sıralama veritabanında değil uygulamada (DB collation bayt sırası)
        const children = sortByName(
          await db.folder.findMany({ where: { parentId: access.folder.id } }),
        );
        // Alt klasörlerdeki ek yetkiler bu listede yansıtılır
        const grants = await db.folderGrant.findMany({
          where: { userId: actor.id, folderId: { in: children.map((c) => c.id) } },
        });
        const grantOf = new Map(grants.map((g) => [g.folderId, g.role]));
        const rank = { viewer: 0, editor: 1, admin: 2 } as const;
        return {
          folder: toFolder(access.folder, access.role),
          path: access.path,
          folders: children.map((c) => {
            const g = grantOf.get(c.id);
            return toFolder(c, g && rank[g] > rank[access.role] ? g : access.role);
          }),
          documents: sortByName(
            (
              await db.document.findMany({
                where: { folderId: access.folder.id, deletedAt: null },
                include: documentInclude,
              })
            )
              .map(toDocument)
              .filter((d) => d !== null),
          ),
        };
      },
    );

    r.post(
      '/folders',
      { schema: { body: createFolderSchema, response: { 201: folderSchema } } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { parentId, name } = request.body;
        const parent = await requireFolderAccess(db, actor, parentId, 'folder.create');
        if (
          await db.folder.findUnique({
            where: { parentId_name: { parentId, name } },
            select: { id: true },
          })
        ) {
          throw conflict(`"${name}" adlı bir klasör zaten var`);
        }
        const folder = await db.$transaction(async (tx) => {
          const f = await tx.folder.create({
            data: {
              projectId: parent.folder.projectId,
              parentId,
              name,
              nameSearch: searchKey(name),
              createdById: actor.id,
            },
          });
          await audit(tx, {
            projectId: f.projectId,
            actorId: actor.id,
            action: 'folder.create',
            entityType: 'folder',
            entityId: f.id,
            data: { name, parentId },
          });
          return f;
        });
        return reply.code(201).send(toFolder(folder, parent.role));
      },
    );
  };
}
