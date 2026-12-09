import { z } from 'zod';
import {
  ISSUE_PRIORITIES,
  ISSUE_STATUSES,
  issuePrioritySchema,
  issueStatusSchema,
} from './issues.js';
import type { Issue } from './issues.js';
import { bcfVersionSchema } from './bcf.js';
import { searchKey } from './search.js';
import { trCollator } from './sort.js';

/**
 * Issue listesi (dilim 2.6c; Forma: Search, Sort, and Filter Issues; Saved and Quick Filters):
 * sorgu, süzme ve sıralama kuralları, kayıtlı süzgeçler, toplu işlemler ve dışa aktarma.
 */

const csv = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .max(20_000)
    .optional()
    .transform((v) => (v ? v.split(',').filter(Boolean) : []))
    .pipe(z.array(item).max(500));
const flag = z.enum(['true', 'false']).optional();
const day = z.iso.date().optional();

/** Atanan süzgeci değeri: `none` ya da `member:<id>`, `role:<id>`, `company:<id>` */
export const assigneeFilterSchema = z
  .string()
  .regex(/^(none|(member|role|company):[0-9a-f-]{36})$/, 'Invalid assignee filter');

export const ISSUE_SORT_FIELDS = [
  'number',
  'title',
  'status',
  'priority',
  'startDate',
  'dueDate',
  'createdAt',
  'updatedAt',
] as const;
export type IssueSortField = (typeof ISSUE_SORT_FIELDS)[number];

/** Özel alan süzgeci (liste/çoklu liste): alan kimliği → seçilen değerler, JSON */
const customFilterSchema = z
  .string()
  .max(10_000)
  .optional()
  .transform((v, ctx) => {
    if (!v) return {};
    try {
      return JSON.parse(v) as unknown;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Invalid custom field filter' });
      return z.NEVER;
    }
  })
  .pipe(z.record(z.uuid(), z.array(z.string().max(64)).max(400)));

export const issueListQuerySchema = z.object({
  status: csv(issueStatusSchema),
  /** Tek tip (eski bağlantılar); `typeIds` ile birleşir */
  typeId: z.uuid().optional(),
  typeIds: csv(z.uuid()),
  assignee: csv(assigneeFilterSchema),
  createdBy: csv(z.uuid()),
  rootCauseIds: csv(z.uuid()),
  /** Konum (2.11c): seçilen konum ya da alt konumundaki Issue'lar */
  locationIds: csv(z.uuid()),
  priority: csv(z.union([issuePrioritySchema, z.literal('none')])),
  published: flag,
  dueFrom: day,
  dueTo: day,
  createdFrom: day,
  createdTo: day,
  custom: customFilterSchema,
  assignedToMe: flag,
  createdByMe: flag,
  overdue: flag,
  q: z.string().trim().max(200).optional(),
  /** Silinenler (2.6b): yalnızca silinmiş Issue'lar listelenir */
  deleted: flag,
  sort: z.enum(ISSUE_SORT_FIELDS).optional(),
  dir: z.enum(['asc', 'desc']).optional(),
});
export type IssueListQuery = z.input<typeof issueListQuerySchema>;
export type ParsedIssueListQuery = z.output<typeof issueListQuerySchema>;
export const ISSUE_QUERY_KEYS = issueListQuerySchema.keyof().options;

/**
 * Sorgunun Issue nesnesiyle denetlenebilen kısmı (`assignedToMe` rol/şirket üyeliği ister, API'de).
 * Liste arayüzü ile API aynı kuralı kullanır.
 */
export function matchIssue(
  issue: Issue,
  q: ParsedIssueListQuery,
  ctx: { userId: string; today: string },
): boolean {
  if (q.status.length && !q.status.includes(issue.status)) return false;
  const types = q.typeId ? [...q.typeIds, q.typeId] : q.typeIds;
  if (types.length && !types.includes(issue.type.id)) return false;
  if (q.assignee.length) {
    const a = issue.assignee;
    const key = a ? `${a.principalType}:${a.principalId}` : 'none';
    if (!q.assignee.includes(key)) return false;
  }
  if (q.createdBy.length && !q.createdBy.includes(issue.createdBy.id)) return false;
  if (q.createdByMe === 'true' && issue.createdBy.id !== ctx.userId) return false;
  if (q.rootCauseIds.length && !q.rootCauseIds.includes(issue.rootCause?.id ?? '')) return false;
  if (q.locationIds.length && !issue.location?.ids.some((id) => q.locationIds.includes(id)))
    return false;
  if (q.priority.length && !q.priority.includes(issue.priority ?? 'none')) return false;
  if (q.published && (issue.publishedAt !== null) !== (q.published === 'true')) return false;
  if (!inRange(issue.dueDate, q.dueFrom, q.dueTo)) return false;
  if (!inRange(issue.createdAt.slice(0, 10), q.createdFrom, q.createdTo)) return false;
  for (const [fieldId, wanted] of Object.entries(q.custom)) {
    if (!wanted.length) continue;
    const v = issue.custom[fieldId];
    const values = Array.isArray(v) ? v : v === undefined ? [] : [String(v)];
    if (!values.some((x) => wanted.includes(x))) return false;
  }
  if (
    q.overdue === 'true' &&
    (!issue.dueDate || issue.dueDate >= ctx.today || issue.status === 'closed')
  )
    return false;
  if (q.q) {
    const needle = searchKey(q.q);
    if (!searchKey(issue.title).includes(needle) && String(issue.number) !== q.q.replace(/^#/, ''))
      return false;
  }
  return true;
}

function inRange(value: string | null, from?: string, to?: string) {
  if (!from && !to) return true;
  if (!value) return false;
  return (!from || value >= from) && (!to || value <= to);
}

/** Sıralama: boş değerler yönden bağımsız sonda; eşitlikte yeni numara önce */
export function sortIssues(
  items: Issue[],
  field: IssueSortField = 'number',
  dir: 'asc' | 'desc' = 'desc',
) {
  const sign = dir === 'asc' ? 1 : -1;
  const rank = (i: Issue): string | number | null => {
    switch (field) {
      case 'number':
        return i.number;
      case 'title':
        return i.title;
      case 'status':
        return ISSUE_STATUSES.indexOf(i.status);
      case 'priority':
        return i.priority ? ISSUE_PRIORITIES.indexOf(i.priority) : null;
      default:
        return i[field];
    }
  };
  return [...items].sort((a, b) => {
    const x = rank(a);
    const y = rank(b);
    if (x === null || y === null) return x === y ? b.number - a.number : x === null ? 1 : -1;
    const c =
      typeof x === 'string' && typeof y === 'string'
        ? trCollator.compare(x, y)
        : (x as number) - (y as number);
    return c !== 0 ? c * sign : b.number - a.number;
  });
}

// --- Kayıtlı süzgeçler ---

/** Saklanan sorgu: liste adresindeki dizgilerin aynısı (bilinmeyen anahtar yok) */
export const savedQuerySchema = z
  .record(z.string(), z.string().max(20_000))
  .refine((r) => Object.keys(r).every((k) => (ISSUE_QUERY_KEYS as readonly string[]).includes(k)), {
    message: 'Unknown filter field',
  })
  .refine((r) => issueListQuerySchema.safeParse(r).success, { message: 'Invalid filter' });

export const issueSavedFilterSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** Projedeki herkesle paylaşılan (Forma: "who can access this filter") */
  shared: z.boolean(),
  query: z.record(z.string(), z.string()),
  owner: z.object({ id: z.uuid(), name: z.string() }),
  canEdit: z.boolean(),
});
export type IssueSavedFilter = z.infer<typeof issueSavedFilterSchema>;
export const createSavedFilterSchema = z.object({
  name: z.string().trim().min(1, 'Name cannot be empty').max(100),
  shared: z.boolean().default(false),
  query: savedQuerySchema,
});
export type CreateSavedFilterInput = z.input<typeof createSavedFilterSchema>;
export const updateSavedFilterSchema = z
  .object({
    name: z.string().trim().min(1, 'Name cannot be empty').max(100),
    shared: z.boolean(),
    query: savedQuerySchema,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'No changes');
export type UpdateSavedFilterInput = z.infer<typeof updateSavedFilterSchema>;

// --- Toplu işlemler ---

export const bulkIssueSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(500),
  /** Yalnızca silmede: etkinliğe yazılan neden */
  reason: z.string().trim().max(2000).optional(),
});
export const bulkIssueResultSchema = z.object({
  done: z.array(z.uuid()),
  failed: z.array(z.object({ id: z.uuid(), message: z.string() })),
});
export type BulkIssueResult = z.infer<typeof bulkIssueResultSchema>;

// --- Dışa aktarma (Forma: Export Issues and Issues Reports) ---

/** Biçim başına en çok Issue (Forma ile aynı) */
export const ISSUE_EXPORT_LIMITS = { xlsx: 10_000, pdfSummary: 1000, pdfDetail: 500 } as const;

export const issueExportSchema = z
  .object({
    format: z.enum(['xlsx', 'pdf', 'bcf']),
    /** Yalnızca BCF: sürüm (2.1 Revit/Forma uyumlu, varsayılan) */
    bcfVersion: bcfVersionSchema.default('2.1'),
    /** Özet (tablo) ya da ayrıntılı (Issue başına sayfa bölümü; yalnızca PDF) */
    layout: z.enum(['summary', 'detail']).default('summary'),
    title: z.string().trim().min(1, 'Title cannot be empty').max(200).default('Issue report'),
    /** Seçilen Issue'lar; verilmezse `query` (yoksa tüm görünürler) */
    ids: z.array(z.uuid()).max(ISSUE_EXPORT_LIMITS.xlsx).optional(),
    query: savedQuerySchema.optional(),
    options: z
      .object({
        cover: z.boolean().default(true),
        customFields: z.boolean().default(true),
        comments: z.boolean().default(true),
        photos: z.boolean().default(true),
      })
      .prefault({}),
  })
  .refine((e) => e.format === 'pdf' || e.layout === 'summary', {
    message: 'The detailed report is only available as PDF',
    path: ['layout'],
  });
export type IssueExportInput = z.input<typeof issueExportSchema>;

/** Hesap tablosu/CSV hücresinde formül çalıştırmayı önler (CSV/XLSX enjeksiyonu) */
/**
 * Hesap tablosunda formül sayılabilecek hücreyi metne çevirir. Baştaki boşluklar atlanarak bakılır
 * (bazı programlar " =1+1"i de formül sayar) ve tam genişlikli ＝＋－＠ de sayılır (2.12 not B-3).
 */
const FORMULA = /^[\t\r]|^[\s\u00a0\u3000]*[=+\-@\uff1d\uff0b\uff0d\uff20]/;
export const neutralizeFormula = (v: string) => (FORMULA.test(v) ? `'${v}` : v);
