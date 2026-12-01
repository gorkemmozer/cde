import {
  canFolder,
  createFolderSchema,
  folderContentsSchema,
  folderSchema,
  folderTreeResultSchema,
  folderTreeSchema,
  searchKey,
  sortByName,
  type Folder,
  type FolderLevel,
} from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getActor, requireFolderAccess } from '../access/access.js';
import { audit } from '../access/audit.js';
import { Prisma, type PrismaClient } from '@cde/db';
import { documentInclude, toDocument } from '../files/mapping.js';
import { nameTaken } from '../files/guard.js';
import type { UserStore } from './me.js';

function toFolder(
  f: { id: string; parentId: string | null; name: string; createdAt: Date },
  myLevel: FolderLevel,
): Folder {
  return {
    id: f.id,
    parentId: f.parentId,
    name: f.name,
    myLevel,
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
        // Türkçe sıralama veritabanında değil uygulamada (DB collation bayt sırası).
        // Görünmeyen alt klasörler listelenmez; yalnızca yolda kalan klasörün içeriği gösterilmez.
        const children = sortByName(
          (await db.folder.findMany({ where: { parentId: access.folder.id } })).filter((c) =>
            access.traversable.has(c.id),
          ),
        );
        const documents = canFolder(access.level, 'document.read')
          ? await db.document.findMany({
              where: { folderId: access.folder.id, deletedAt: null },
              include: documentInclude,
            })
          : [];
        return {
          folder: toFolder(access.folder, access.level),
          path: access.path,
          folders: children.map((c) => toFolder(c, access.levels.get(c.id) ?? 'none')),
          documents: sortByName(documents.map(toDocument).filter((d) => d !== null)),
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
        const sameName = await db.folder.findUnique({
          where: { parentId_name: { parentId, name } },
          select: { deletedAt: true },
        });
        if (sameName) throw nameTaken(name, Boolean(sameName.deletedAt));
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
        return reply.code(201).send(toFolder(folder, parent.level));
      },
    );

    // Klasör yükleme (1.7d): yolları tek işlemde oluşturur; var olan klasör yeniden kullanılır.
    // Silinmiş aynı adlı klasör varsa 409 (ADR 0011). Eşzamanlı istekte P2002 → baştan dene.
    r.post(
      '/folders/:folderId/tree',
      {
        schema: {
          params: z.object({ folderId: z.uuid() }),
          body: folderTreeSchema,
          response: { 200: folderTreeResultSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const root = await requireFolderAccess(db, actor, request.params.folderId, 'folder.create');
        // Tüm ön ekler, sığdan derine
        const all = new Map<string, string[]>();
        for (const path of request.body.paths)
          for (let i = 1; i <= path.length; i++) {
            const prefix = path.slice(0, i);
            all.set(JSON.stringify(prefix), prefix);
          }
        const ordered = [...all.values()].sort((a, b) => a.length - b.length);

        for (let attempt = 1; ; attempt++) {
          try {
            return await db.$transaction(async (tx) => {
              const ids = new Map<string, string>([['[]', root.folder.id]]);
              const result: { path: string[]; id: string; created: boolean }[] = [];
              for (const path of ordered) {
                const parentId = ids.get(JSON.stringify(path.slice(0, -1)));
                const name = path.at(-1);
                if (!parentId || !name) throw new Error('Klasör yolu çözülemedi');
                const existing = await tx.folder.findUnique({
                  where: { parentId_name: { parentId, name } },
                });
                if (existing?.deletedAt) throw nameTaken(name, true);
                const folder =
                  existing ??
                  (await tx.folder.create({
                    data: {
                      projectId: root.folder.projectId,
                      parentId,
                      name,
                      nameSearch: searchKey(name),
                      createdById: actor.id,
                    },
                  }));
                if (!existing) {
                  await audit(tx, {
                    projectId: folder.projectId,
                    actorId: actor.id,
                    action: 'folder.create',
                    entityType: 'folder',
                    entityId: folder.id,
                    data: { name, parentId, via: 'folder-upload' },
                  });
                }
                ids.set(JSON.stringify(path), folder.id);
                result.push({ path, id: folder.id, created: !existing });
              }
              return { folders: result };
            });
          } catch (err) {
            const race =
              err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
            if (!race || attempt >= 3) throw err;
          }
        }
      },
    );
  };
}
