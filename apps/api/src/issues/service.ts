// Issues (dilim 2.3): erişim, eşleme ve varsayılan tipler. Ortak kayıt altyapısı: ADR 0013.
import {
  canChangeIssueStatus,
  canFolder,
  canRecord,
  canViewRecord,
  DEFAULT_ISSUE_TYPES,
  derivativeKindsFor,
  modelPlacementInputSchema,
  type Placement,
  type PlacementInput,
  isBrowserViewable,
  type Location,
  locationPath,
  searchKey,
  type Issue,
  type IssueLevel,
  type IssueStatus,
  type PrincipalType,
  type RecordState,
  type Subject,
  toolLevel,
  visibleIssueTypes,
} from '@cde/shared';
import type { Prisma, PrismaClient } from '@cde/db';
import {
  projectFolderLevels,
  requireDocumentAccess,
  requireProjectAccess,
  type Actor,
} from '../access/access.js';
import { displayName, principalNames } from '../access/principals.js';
import { forbidden, HttpError, notFound } from '../http/errors.js';
import { recordState } from '../records/service.js';
import { customValues } from './config.js';
import { loadLocations } from '../routes/locations.js';

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Projede kategori yoksa Türkçe varsayılanları kurar. Eşzamanlı ilk istekler proje başına
 * transaction kilidiyle sıraya girer (biri kurarken diğeri yarım listeyi görmesin).
 */
export async function ensureIssueTypes(db: PrismaClient, projectId: string) {
  if (await db.issueCategory.count({ where: { projectId } })) return;
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`issue-types:${projectId}`}))`;
    if (await tx.issueCategory.count({ where: { projectId } })) return;
    for (const { category, types } of DEFAULT_ISSUE_TYPES) {
      await tx.issueCategory.create({
        data: {
          projectId,
          name: category,
          nameSearch: searchKey(category),
          types: {
            create: types.map((name) => ({ name, nameSearch: searchKey(name) })),
          },
        },
      });
    }
  });
}

export const issueInclude = {
  participants: true,
  placement: {
    include: {
      document: { select: { name: true, folderId: true, deletedAt: true } },
      version: { select: { number: true } },
    },
  },
  createdBy: { select: { id: true, name: true, username: true } },
  issue: {
    include: {
      type: { include: { category: { select: { name: true } } } },
      rootCause: { include: { category: { select: { name: true } } } },
    },
  },
} as const satisfies Prisma.RecordInclude;
export type IssueRow = Prisma.RecordGetPayload<{ include: typeof issueInclude }>;

export interface IssueAccess {
  subject: Subject;
  level: IssueLevel;
  /** Tipe göre görünürlük (2.6b): görünen tip kimlikleri; null = tümü */
  visibleTypes: ReadonlySet<string> | null;
}

/** Projedeki Issues seviyem ve görünen tiplerim (üye olmayana 404) */
export async function issueAccess(db: Db, actor: Actor, projectId: string): Promise<IssueAccess> {
  const subject = await requireProjectAccess(db as PrismaClient, actor, projectId, 'project.read');
  const rows = subject.isAdmin
    ? []
    : await db.toolPermission.findMany({
        where: { projectId, tool: 'issues' },
        select: {
          principalType: true,
          principalId: true,
          level: true,
          allIssueTypes: true,
          issueTypeIds: true,
        },
      });
  const entries = rows.map((e) => ({
    principalType: e.principalType,
    principalId: e.principalId,
    level: e.level,
    issueTypes: e.allIssueTypes ? null : e.issueTypeIds,
  }));
  return {
    subject,
    level: toolLevel('issues', entries, subject),
    visibleTypes: visibleIssueTypes(entries, subject),
  };
}

export const typeVisibleTo = (access: Pick<IssueAccess, 'visibleTypes'>, typeId: string) =>
  !access.visibleTypes || access.visibleTypes.has(typeId);

/** Issue kaydının görünürlük durumu: ortak kayıt durumu + tipin kişiye açıklığı */
export function issueState(
  row: Parameters<typeof recordState>[0] & { issue?: { typeId: string } | null },
  access: Pick<IssueAccess, 'visibleTypes'>,
): RecordState {
  return {
    ...recordState(row),
    typeVisible: !row.issue || typeVisibleTo(access, row.issue.typeId),
  };
}

/** Görebildiği Issue (göremediği, silinmiş, başka araca ait veya yok: 404) */
export async function loadVisibleIssue(db: Db, actor: Actor, recordId: string) {
  const row = await db.record.findUnique({ where: { id: recordId }, include: issueInclude });
  if (!row || row.tool !== 'issues' || !row.issue) throw notFound('Issue');
  const access = await issueAccess(db, actor, row.projectId).catch(() => {
    throw notFound('Issue');
  });
  const state = issueState(row, access);
  if (!canViewRecord(access.level, state, access.subject)) throw notFound('Issue');
  return { row, state, ...access };
}

/** Konumun yolu ve kökten kimlikleri (süzgeç alt konumları kapsar) */
export function issueLocation(id: string, items: readonly Location[]) {
  const byId = new Map(items.map((l) => [l.id, l]));
  if (!byId.has(id)) return null;
  const ids: string[] = [];
  for (
    let cur = byId.get(id);
    cur && !ids.includes(cur.id);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined
  )
    ids.unshift(cur.id);
  return { id, ids, path: locationPath(id, items) };
}

/**
 * Dosyaların kişiye görünürlüğü (klasör yetkisi, ADR 0010): yerleşim ve dosya adı taşıyan etkinlik
 * yalnızca dosyanın klasörünü görebilene gösterilir (2.12 bulgu 3).
 */
export async function documentVisibility(
  db: Db,
  projectId: string,
  subject: Subject,
  documentIds: readonly string[],
): Promise<(documentId: string) => boolean> {
  if (!documentIds.length) return () => false;
  const docs = await db.document.findMany({
    where: { id: { in: [...new Set(documentIds)] }, projectId },
    select: { id: true, folderId: true, deletedAt: true },
  });
  const folders = await projectFolderLevels(db as PrismaClient, projectId, subject);
  const ok = new Set(
    docs
      .filter(
        (d) =>
          !d.deletedAt &&
          !folders.hidden.has(d.folderId) &&
          canFolder(folders.levels.get(d.folderId) ?? 'none', 'document.read'),
      )
      .map((d) => d.id),
  );
  return (id) => ok.has(id);
}

/** Yerleşim etkinliği tarafı: dosya kimliği ve gösterilecek ad (eski kayıtlarda yalnızca metin) */
type PlacementRef = { documentId: string; label: string } | string | null;

/**
 * Etkinlik akışındaki yerleşim değişikliklerini kişiye göre süzer: iki taraftan biri görünmeyen
 * dosyadaysa (ya da eski, kimliksiz kayıtsa) yalnızca "değiştirdi" kalır.
 */
export async function filterPlacementActivity<
  T extends { kind: string; data: Record<string, unknown> },
>(db: Db, projectId: string, subject: Subject, feed: T[]): Promise<T[]> {
  const isPlacement = (a: T) => a.kind === 'field' && a.data.field === 'placement';
  const refs = feed.filter(isPlacement).flatMap((a) => [a.data.from, a.data.to] as PlacementRef[]);
  const ids = refs.flatMap((r) => (r && typeof r === 'object' ? [r.documentId] : []));
  const visible = await documentVisibility(db, projectId, subject, ids);
  const show = (r: PlacementRef) =>
    r === null
      ? { ok: true, label: null }
      : typeof r === 'string'
        ? { ok: false, label: null }
        : { ok: visible(r.documentId), label: r.label };
  return feed.map((a) => {
    if (!isPlacement(a)) return a;
    const from = show(a.data.from as PlacementRef);
    const to = show(a.data.to as PlacementRef);
    const hidden = !from.ok || !to.ok;
    return {
      ...a,
      data: {
        field: 'placement',
        from: hidden ? null : from.label,
        to: hidden ? null : to.label,
        hidden,
      },
    };
  });
}

const dateOut = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Kayıtları API biçimine çevirir; katılımcı adları tek sorguda çözülür */
export async function toIssues(db: Db, rows: IssueRow[], access: IssueAccess): Promise<Issue[]> {
  if (rows.length === 0) return [];
  const projectId = rows[0]?.projectId ?? '';
  const nameOf = await principalNames(
    db,
    projectId,
    rows.flatMap((r) => r.participants),
  );
  // Yerleşim yalnızca dosyayı görebilene gösterilir (klasör yetkisi, ADR 0010)
  // Konum yolları: projenin konumları bir kez yüklenir
  const locations = rows.some((r) => r.issue?.locationId) ? await loadLocations(db, projectId) : [];
  const folders = rows.some((r) => r.placement)
    ? await projectFolderLevels(db as PrismaClient, projectId, access.subject)
    : null;
  const canSeeFolder = (folderId: string) =>
    !!folders &&
    !folders.hidden.has(folderId) &&
    canFolder(folders.levels.get(folderId) ?? 'none', 'document.read');
  return rows.map((r) => {
    const issue = r.issue;
    if (!issue) throw new Error(`Issue fields missing: ${r.id}`);
    const state = issueState(r, access);
    const ref = (p: { principalType: PrincipalType; principalId: string }) => ({
      principalType: p.principalType as 'member' | 'role' | 'company',
      principalId: p.principalId,
      name: nameOf(p.principalType, p.principalId) ?? '—',
    });
    const assignee = r.participants.find((p) => p.kind === 'assignee');
    const status = r.status as IssueStatus;
    const p = r.placement;
    const placementVisible = !!p && !p.document.deletedAt && canSeeFolder(p.document.folderId);
    return {
      id: r.id,
      projectId: r.projectId,
      number: r.number,
      title: r.title,
      description: issue.description,
      status,
      priority: (issue.priority as Issue['priority']) ?? null,
      type: { id: issue.type.id, name: issue.type.name, category: issue.type.category.name },
      rootCause: issue.rootCause && {
        id: issue.rootCause.id,
        name: issue.rootCause.name,
        category: issue.rootCause.category.name,
      },
      custom: customValues(issue.custom),
      assignee: assignee ? ref(assignee) : null,
      watchers: r.participants.filter((p) => p.kind === 'watcher').map(ref),
      startDate: dateOut(issue.startDate),
      dueDate: dateOut(issue.dueDate),
      location: issue.locationId ? issueLocation(issue.locationId, locations) : null,
      locationDetail: issue.locationDetail,
      createdBy: { id: r.createdBy.id, name: displayName(r.createdBy) },
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      publishedAt: r.publishedAt?.toISOString() ?? null,
      deletedAt: r.deletedAt?.toISOString() ?? null,
      placement: p && placementVisible ? toPlacement(p) : null,
      placementHidden: !!p && !placementVisible,
      can: {
        edit: canRecord(access.level, state, access.subject, 'edit'),
        comment: canRecord(access.level, state, access.subject, 'comment'),
        publish:
          !state.published &&
          !state.deleted &&
          canChangeIssueStatus(access.level, state, access.subject, 'draft', 'open'),
        delete: canRecord(access.level, state, access.subject, 'delete'),
        restore: canRecord(access.level, state, access.subject, 'restore'),
      },
    };
  });
}

type PlacementRow = NonNullable<IssueRow['placement']>;
const modelDataSchema = modelPlacementInputSchema.pick({ point: true, camera: true, guid: true });

function toPlacement(p: PlacementRow): Placement {
  const file = {
    versionId: p.versionId,
    documentId: p.documentId,
    documentName: p.document.name,
    versionNumber: p.version.number,
  };
  if (p.kind === 'model') return { kind: 'model', ...file, ...modelDataSchema.parse(p.data) };
  return { kind: 'pdf', ...file, page: p.page ?? 1, x: p.x ?? 0, y: p.y ?? 0 };
}

/**
 * Yerleşim girdisini doğrular: sürüm bu projede, silinmemiş, tarayıcıda görüntülenebilir (PDF) ve
 * kişi dosyayı görebiliyor. Dosyayı göremeyene 404 (varlığı sızmaz).
 */
export async function resolvePlacement(
  db: PrismaClient,
  actor: Actor,
  projectId: string,
  input: PlacementInput,
) {
  const version = await db.version.findUnique({
    where: { id: input.versionId },
    include: {
      document: {
        select: { id: true, name: true, projectId: true, folderId: true, deletedAt: true },
      },
    },
  });
  if (!version || version.document.deletedAt || version.document.projectId !== projectId)
    throw notFound('File');
  const { level } = await requireDocumentAccess(db, actor, version.document.folderId);
  const file = { documentId: version.document.id, versionId: version.id, kind: input.kind, level };
  const label = `${version.document.name} v${version.number}`;
  if (input.kind === 'model') {
    // 3B yerleşim yalnızca 3B görüntülenen (Fragments türevi olan) dosyada
    if (!derivativeKindsFor(version.document.name).includes('fragments'))
      throw new HttpError(
        400,
        'not_placeable',
        'This file cannot be viewed in 3D; the Issue cannot be placed',
      );
    const { point, camera, guid } = input;
    return {
      ...file,
      page: null,
      x: null,
      y: null,
      data: { point, camera, guid } as Prisma.InputJsonObject,
      summary: `${label} (model${guid ? ` ${guid}` : ''})`,
    };
  }
  if (!isBrowserViewable(version.document.name))
    throw new HttpError(400, 'not_placeable', 'An Issue can only be placed on a PDF sheet');
  return {
    ...file,
    page: input.page,
    x: input.x,
    y: input.y,
    data: undefined,
    summary: `${label} s.${input.page}`,
  };
}

/** Ayarlar (kategori/tip, durumlar, kök nedenler, özel alanlar) yalnızca araç yöneticisi */
export async function requireIssueAdmin(db: Db, actor: Actor, projectId: string) {
  const access = await issueAccess(db, actor, projectId);
  if (access.level !== 'admin') throw forbidden();
  return access;
}
