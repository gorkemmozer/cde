import {
  canMarkup,
  markupShapeSchema,
  markupStyleSchema,
  type FolderLevel,
  type Markup,
} from '@cde/shared';
import type { Prisma } from '@cde/db';
import { displayName } from '../access/principals.js';

type Tx = Prisma.TransactionClient;

export const markupInclude = {
  createdBy: { select: { id: true, name: true, username: true } },
} satisfies Prisma.MarkupInclude;

export type MarkupRow = Prisma.MarkupGetPayload<{ include: typeof markupInclude }>;

export const markupState = (row: { published: boolean; createdById: string }, actorId: string) => ({
  published: row.published,
  mine: row.createdById === actorId,
});

export function toMarkup(row: MarkupRow, level: FolderLevel, actorId: string): Markup {
  const state = markupState(row, actorId);
  return {
    id: row.id,
    versionId: row.versionId,
    page: row.page,
    shape: markupShapeSchema.parse(row.shape),
    style: markupStyleSchema.parse(row.style),
    published: row.published,
    createdBy: { id: row.createdBy.id, name: displayName(row.createdBy) },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    can: {
      edit: canMarkup(level, state, 'edit'),
      delete: canMarkup(level, state, 'delete'),
      publish: canMarkup(level, state, 'publish'),
      unpublish: canMarkup(level, state, 'unpublish'),
    },
  };
}

/**
 * Yeni sürüm oluşturulduğunda bir önceki sürümdeki işaretlemeleri ona kopyalar (Forma "markup
 * promotion"; kullanıcı kararı 2026-12-02). Yayımlanmış/yayımlanmamış durumu ve oluşturan korunur;
 * eski sürümdekiler yerinde kalır. Sürümü oluşturan transaction içinde çağrılır.
 */
export async function promoteMarkups(
  tx: Tx,
  version: { id: string; documentId: string; number: number },
) {
  const previous = await tx.version.findFirst({
    where: { documentId: version.documentId, number: { lt: version.number } },
    orderBy: { number: 'desc' },
    select: { id: true },
  });
  if (!previous) return 0;
  const rows = await tx.markup.findMany({ where: { versionId: previous.id } });
  if (!rows.length) return 0;
  await tx.markup.createMany({
    data: rows.map((m) => ({
      documentId: m.documentId,
      versionId: version.id,
      page: m.page,
      kind: m.kind,
      shape: m.shape as Prisma.InputJsonValue,
      style: m.style as Prisma.InputJsonValue,
      published: m.published,
      sourceId: m.id,
      createdById: m.createdById,
      createdAt: m.createdAt,
    })),
  });
  return rows.length;
}
