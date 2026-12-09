import {
  canMarkup,
  canViewRecord,
  markupShapeSchema,
  markupStyleSchema,
  type FolderLevel,
  type Markup,
} from '@cde/shared';
import type { Prisma, PrismaClient } from '@cde/db';
import type { Actor } from '../access/access.js';
import { displayName } from '../access/principals.js';
import { forbidden, HttpError } from '../http/errors.js';
import { issueAccess, issueState } from '../issues/service.js';

type Tx = Prisma.TransactionClient;

export const markupInclude = {
  createdBy: { select: { id: true, name: true, username: true } },
  issue: {
    select: {
      id: true,
      number: true,
      title: true,
      createdById: true,
      publishedAt: true,
      deletedAt: true,
      participants: { select: { kind: true, principalType: true, principalId: true } },
      issue: { select: { typeId: true } },
    },
  },
} satisfies Prisma.MarkupInclude;

export type MarkupRow = Prisma.MarkupGetPayload<{ include: typeof markupInclude }>;

export const markupState = (row: { published: boolean; createdById: string }, actorId: string) => ({
  published: row.published,
  mine: row.createdById === actorId,
});

/** Bağlı Issue'yu kişi görebiliyor mu (Issue araç yetkisiyle); yalnızca gerekirse yüklenir */
export async function issueVisibility(
  db: PrismaClient,
  actor: Actor,
  projectId: string,
  rows: MarkupRow[],
): Promise<(issue: NonNullable<MarkupRow['issue']>) => boolean> {
  if (!rows.some((r) => r.issue)) return () => false;
  const access = await issueAccess(db, actor, projectId);
  return (issue) => canViewRecord(access.level, issueState(issue, access), access.subject);
}

export function toMarkup(
  row: MarkupRow,
  level: FolderLevel,
  actorId: string,
  canSeeIssue: (issue: NonNullable<MarkupRow['issue']>) => boolean = () => false,
): Markup {
  const state = markupState(row, actorId);
  const issue = row.issue && canSeeIssue(row.issue) ? row.issue : null;
  return {
    id: row.id,
    versionId: row.versionId,
    page: row.page,
    shape: markupShapeSchema.parse(row.shape),
    style: markupStyleSchema.parse(row.style),
    published: row.published,
    issue: issue && { id: issue.id, number: issue.number, title: issue.title },
    createdBy: { id: row.createdBy.id, name: displayName(row.createdBy) },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    can: {
      edit: canMarkup(level, state, 'edit'),
      delete: canMarkup(level, state, 'delete'),
      publish: canMarkup(level, state, 'publish'),
      // Damga yayımdan kaldırılamaz (2.10e)
      unpublish: row.kind !== 'stamp' && canMarkup(level, state, 'unpublish'),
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
  // Damgalar yeni sürüme aktarılmaz (Forma; onay o sürüme aittir)
  const rows = await tx.markup.findMany({
    where: { versionId: previous.id, kind: { not: 'stamp' } },
  });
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
      issueId: m.issueId,
      createdById: m.createdById,
      createdAt: m.createdAt,
    })),
  });
  return rows.length;
}

/**
 * İşaretlemeden Issue (dilim 2.5b): bağlanacak işaretlemeler Issue'nun PDF yerleşimiyle aynı sürüm ve
 * sayfada, kişinin düzenleyebildiği ve henüz bağlanmamış olmalı. Bağlanan işaretleme Issue ile
 * birlikte görünür olsun diye yayımlanır (Forma: Issue işaretlemeleri yayımlanmış sayılır).
 */
export async function assertLinkableMarkups(
  db: PrismaClient,
  actor: Actor,
  level: FolderLevel,
  placement: { kind: string; versionId: string; page: number | null } | null,
  ids: string[],
) {
  if (!ids.length) return;
  if (placement?.kind !== 'pdf')
    throw new HttpError(
      400,
      'markup_needs_placement',
      'A markup can only be linked to an Issue placed on a sheet',
    );
  const rows = await db.markup.findMany({ where: { id: { in: ids } } });
  for (const id of ids) {
    const m = rows.find((r) => r.id === id);
    if (!m || !canMarkup(level, markupState(m, actor.id), 'view'))
      throw new HttpError(400, 'invalid_markup', 'Markup not found');
    if (m.versionId !== placement.versionId || m.page !== placement.page)
      throw new HttpError(
        400,
        'invalid_markup',
        'The markup must be on the same sheet as the Issue',
      );
    if (m.issueId)
      throw new HttpError(409, 'markup_linked', 'The markup is already linked to an Issue');
    if (!canMarkup(level, markupState(m, actor.id), 'edit')) throw forbidden();
  }
}

/** Aynı transaction'da bağlar; araya giren başka bağlamada (yarış) 409 */
export async function linkMarkups(tx: Tx, issueId: string, ids: string[]) {
  if (!ids.length) return;
  const { count } = await tx.markup.updateMany({
    where: { id: { in: ids }, issueId: null },
    data: { issueId, published: true },
  });
  if (count !== new Set(ids).size)
    throw new HttpError(409, 'markup_linked', 'The markup is already linked to an Issue');
}
