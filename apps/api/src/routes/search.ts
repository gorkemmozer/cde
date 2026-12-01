import {
  canFolder,
  FILE_TYPE_FILTERS,
  searchKey,
  searchQuerySchema,
  searchResultSchema,
  sortByName,
  type SearchResult,
} from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '@cde/db';
import { getActor, projectFolderLevels, requireProjectAccess } from '../access/access.js';
import { documentInclude, toDocument } from '../files/mapping.js';
import type { UserStore } from './me.js';

const LIMIT = 100;
const CANDIDATES = 500;

export function searchRoutes(db: PrismaClient, users: UserStore) {
  return async (app: FastifyInstance) => {
    app.withTypeProvider<ZodTypeProvider>().get(
      '/projects/:projectId/search',
      {
        schema: {
          params: z.object({ projectId: z.uuid() }),
          querystring: searchQuerySchema,
          response: { 200: searchResultSchema },
        },
      },
      async (request): Promise<SearchResult> => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const subject = await requireProjectAccess(db, actor, projectId, 'project.read');
        const { q, type, uploadedBy, from, to } = request.query;
        const key = searchKey(q);
        const docFilters = Boolean(type || uploadedBy || from || to);
        if (!key && !docFilters) return { folders: [], documents: [], truncated: false };

        // Yalnızca görüntüleme yetkisi olan klasörler aranır (ADR 0010: yetkisiz klasör görünmez)
        const { levels, hidden } = await projectFolderLevels(db, projectId, subject);
        const readable = [...levels]
          .filter(([id, level]) => canFolder(level, 'document.read') && !hidden.has(id))
          .map(([id]) => id);
        const where: Prisma.DocumentWhereInput = {
          projectId,
          deletedAt: null,
          folderId: { in: readable },
        };
        const and: Prisma.DocumentWhereInput[] = [];
        if (key) and.push({ nameSearch: { contains: key } });
        if (type)
          and.push({
            OR: FILE_TYPE_FILTERS[type].map((ext) => ({ nameSearch: { endsWith: `.${ext}` } })),
          });
        if (and.length) where.AND = and;

        const candidates = await db.document.findMany({
          where,
          include: documentInclude,
          take: CANDIDATES,
        });
        // Yükleyen ve tarih son sürüme uygulanır (Forma'daki "son güncelleyen/son güncelleme")
        const fromTime = from ? new Date(`${from}T00:00:00`).getTime() : -Infinity;
        const toTime = to ? new Date(`${to}T23:59:59.999`).getTime() : Infinity;
        const docs = candidates
          .map(toDocument)
          .filter((d) => d !== null)
          .filter((d) => {
            const v = d.latestVersion;
            const t = new Date(v.createdAt).getTime();
            return (!uploadedBy || v.uploadedBy.id === uploadedBy) && t >= fromTime && t <= toTime;
          });

        const folderRows =
          key && !docFilters
            ? await db.folder.findMany({
                where: {
                  id: { in: readable },
                  nameSearch: { contains: key },
                  parentId: { not: null },
                },
                take: CANDIDATES,
              })
            : [];

        // Yollar: projenin klasör ağacı bir kez okunur
        const all = await db.folder.findMany({
          where: { projectId },
          select: { id: true, parentId: true, name: true },
        });
        const byId = new Map(all.map((f) => [f.id, f]));
        const pathTo = (folderId: string) => {
          const path: { id: string; name: string }[] = [];
          for (let f = byId.get(folderId); f; f = f.parentId ? byId.get(f.parentId) : undefined)
            path.unshift({ id: f.id, name: f.name });
          return path;
        };

        const documents = sortByName(docs).map((d) => ({ document: d, path: pathTo(d.folderId) }));
        const folders = sortByName(folderRows).map((f) => ({
          folder: {
            id: f.id,
            parentId: f.parentId,
            name: f.name,
            myLevel: levels.get(f.id) ?? 'none',
            createdAt: f.createdAt.toISOString(),
          },
          path: pathTo(f.id),
        }));
        return {
          folders: folders.slice(0, LIMIT),
          documents: documents.slice(0, LIMIT),
          truncated:
            documents.length > LIMIT || folders.length > LIMIT || candidates.length === CANDIDATES,
        };
      },
    );
  };
}
