import { z } from 'zod';
import {
  customFieldSchema,
  customValueSchema,
  customValuesInputSchema,
  issueTypeFieldsSchema,
  rootCauseCategorySchema,
} from './issue-config.js';
import { folderNameSchema } from './projects.js';
import { principalTypeSchema, type Subject } from './permissions.js';
import { canRecord, type RecordState } from './records.js';
import { issueLevelSchema, toolAtLeast, type IssueLevel } from './tools.js';

/**
 * Issues (dilim 2.3). Ortak kayıt altyapısı ADR 0013; burada aracın kendi alanları ve kuralları.
 */

/** Forma durum kümesi. `ACTIVE_ISSUE_STATUSES` varsayılan etkinler; yönetici değiştirir (2.6a). */
export const ISSUE_STATUSES = [
  'draft',
  'open',
  'pending',
  'in_progress',
  'completed',
  'in_review',
  'not_approved',
  'disputed',
  'closed',
] as const;
export const issueStatusSchema = z.enum(ISSUE_STATUSES);
export type IssueStatus = z.infer<typeof issueStatusSchema>;
export const ACTIVE_ISSUE_STATUSES: readonly IssueStatus[] = [
  'draft',
  'open',
  'pending',
  'in_review',
  'closed',
];
export const ISSUE_STATUS_LABELS: Record<IssueStatus, string> = {
  draft: 'Taslak',
  open: 'Açık',
  pending: 'Beklemede',
  in_progress: 'Devam ediyor',
  completed: 'Tamamlandı',
  in_review: 'İncelemede',
  not_approved: 'Onaylanmadı',
  disputed: 'İhtilaflı',
  closed: 'Kapalı',
};

export const ISSUE_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
export const issuePrioritySchema = z.enum(ISSUE_PRIORITIES);
export type IssuePriority = z.infer<typeof issuePrioritySchema>;
export const ISSUE_PRIORITY_LABELS: Record<IssuePriority, string> = {
  low: 'Düşük',
  medium: 'Orta',
  high: 'Yüksek',
  critical: 'Kritik',
};

/** Yeni projede kurulan Türkçe kategori ve tipler (yönetici değiştirebilir) */
export const DEFAULT_ISSUE_TYPES: readonly { category: string; types: readonly string[] }[] = [
  { category: 'Kalite', types: ['Eksik iş', 'Hatalı uygulama', 'Hasar'] },
  { category: 'İSG', types: ['Tehlikeli durum', 'Kural ihlali'] },
  { category: 'Tasarım', types: ['Koordinasyon/çakışma', 'Tasarım hatası', 'Bilgi eksikliği'] },
  { category: 'Saha', types: ['Gözlem', 'Eksikler listesi'] },
];

/**
 * Durum değişikliği kuralı. Taslak ⇔ yayımlanmamış: taslaktan çıkmak yayımlamaktır (oluşturan
 * veya yönet+), taslağa dönmek yayından kaldırmaktır (yönet+). Diğer geçişler düzenleme yetkisi
 * ister; yalnızca etkin durumlara geçilir.
 */
export function canChangeIssueStatus(
  level: IssueLevel,
  r: RecordState,
  s: Subject,
  from: IssueStatus,
  to: IssueStatus,
  /** Projede etkin durumlar (yönetici ayarı); pasif duruma geçilemez */
  active: readonly IssueStatus[] = ACTIVE_ISSUE_STATUSES,
): boolean {
  if (from === to) return true;
  if (!active.includes(to)) return false;
  const manage = toolAtLeast('issues', level, 'manage');
  if (to === 'draft') return manage;
  if (from === 'draft') return manage || r.createdById === s.userId;
  return canRecord(level, r, s, 'edit');
}

// --- API şemaları ---

const principalRef = z.object({
  principalType: principalTypeSchema.exclude(['all']),
  principalId: z.uuid(),
});
export type PrincipalRef = z.infer<typeof principalRef>;
const dateOnly = z.iso.date();
const text = (max: number) => z.string().trim().max(max);

export const issueTypeSchema = z.object({
  id: z.uuid(),
  categoryId: z.uuid(),
  name: z.string(),
  active: z.boolean(),
  /** Alan yönetimi (dilim 2.6a) */
  fields: issueTypeFieldsSchema,
});
export type IssueType = z.infer<typeof issueTypeSchema>;
export const issueCategorySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  active: z.boolean(),
  types: z.array(issueTypeSchema),
});
export type IssueCategory = z.infer<typeof issueCategorySchema>;
export const issueTypeNameSchema = folderNameSchema.max(100);
export const updateIssueTypeSchema = z
  .object({ name: issueTypeNameSchema, active: z.boolean(), fields: issueTypeFieldsSchema })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Değişiklik yok');

/**
 * Yerleşim (dilim 2.4): Issue başına bir dosya sürümünde bir nokta. PDF'te sayfa + sayfa oranı
 * (0–1, sayfanın kendi yönünde); 3B (2.4b) ayrı tür olarak eklenecek.
 */
const ratio = z.number().min(0).max(1);
export const pdfPlacementInputSchema = z.object({
  kind: z.literal('pdf'),
  versionId: z.uuid(),
  page: z.number().int().min(1),
  x: ratio,
  y: ratio,
});
/** 3B (dilim 2.4b): yüzeydeki dünya noktası, kayıtlı kamera, tıklanan IFC elemanı */
const vec3 = z.object({ x: z.number().finite(), y: z.number().finite(), z: z.number().finite() });
export const modelPlacementInputSchema = z.object({
  kind: z.literal('model'),
  versionId: z.uuid(),
  point: vec3,
  camera: z.object({ position: vec3, target: vec3 }),
  guid: z.string().max(64).nullable(),
});
export const placementInputSchema = z.discriminatedUnion('kind', [
  pdfPlacementInputSchema,
  modelPlacementInputSchema,
]);
export type PlacementInput = z.infer<typeof placementInputSchema>;
const placedFile = {
  documentId: z.uuid(),
  documentName: z.string(),
  versionNumber: z.number().int(),
};
export const placementSchema = z.discriminatedUnion('kind', [
  pdfPlacementInputSchema.extend(placedFile),
  modelPlacementInputSchema.extend(placedFile),
]);
export type Placement = z.infer<typeof placementSchema>;

export const createIssueSchema = z.object({
  title: text(300).min(1, 'Başlık boş olamaz'),
  description: text(10_000).optional(),
  typeId: z.uuid(),
  /** Taslak olarak kaydet; değilse `status` (varsayılan Açık) ile yayımlanır */
  draft: z.boolean().default(false),
  status: issueStatusSchema.exclude(['draft']).default('open'),
  priority: issuePrioritySchema.nullable().default(null),
  assignee: principalRef.nullable().default(null),
  watchers: z.array(principalRef).max(100).default([]),
  startDate: dateOnly.nullable().default(null),
  dueDate: dateOnly.nullable().default(null),
  locationDetail: text(500).nullable().default(null),
  placement: placementInputSchema.nullable().default(null),
  /** İşaretlemeden Issue (dilim 2.5b): aynı PDF sürümü ve sayfadaki işaretlemeler bağlanır */
  markupIds: z.array(z.uuid()).max(50).default([]),
  rootCauseId: z.uuid().nullable().default(null),
  /** Özel alan değerleri (dilim 2.6a): alan kimliği → değer */
  custom: customValuesInputSchema.default({}),
});
export type CreateIssueInput = z.input<typeof createIssueSchema>;

export const updateIssueSchema = z
  .object({
    title: text(300).min(1, 'Başlık boş olamaz'),
    description: text(10_000).nullable(),
    typeId: z.uuid(),
    status: issueStatusSchema,
    priority: issuePrioritySchema.nullable(),
    assignee: principalRef.nullable(),
    watchers: z.array(principalRef).max(100),
    startDate: dateOnly.nullable(),
    dueDate: dateOnly.nullable(),
    locationDetail: text(500).nullable(),
    placement: placementInputSchema.nullable(),
    rootCauseId: z.uuid().nullable(),
    /** Verilen alanlar değişir; null siler, verilmeyenler aynen kalır */
    custom: customValuesInputSchema,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Değişiklik yok');
export type UpdateIssueInput = z.infer<typeof updateIssueSchema>;

const principalOut = principalRef.extend({ name: z.string() });
const userRef = z.object({ id: z.uuid(), name: z.string() });

export const issueSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  number: z.number().int(),
  title: z.string(),
  description: z.string().nullable(),
  status: issueStatusSchema,
  priority: issuePrioritySchema.nullable(),
  type: z.object({ id: z.uuid(), name: z.string(), category: z.string() }),
  rootCause: z.object({ id: z.uuid(), name: z.string(), category: z.string() }).nullable(),
  /** Özel alan değerleri (tipten kaldırılmış alanınki de saklanır) */
  custom: z.record(z.string(), customValueSchema),
  assignee: principalOut.nullable(),
  watchers: z.array(principalOut),
  startDate: dateOnly.nullable(),
  dueDate: dateOnly.nullable(),
  locationDetail: z.string().nullable(),
  createdBy: userRef,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  publishedAt: z.iso.datetime().nullable(),
  /** Silinmişse zamanı (2.6b); silineni yalnızca oluşturan ve yönetenler görür */
  deletedAt: z.iso.datetime().nullable(),
  /** Görebildiği dosyadaysa yerleşim; dosyayı göremiyorsa null ve `placementHidden` */
  placement: placementSchema.nullable(),
  placementHidden: z.boolean(),
  /** Bu kişinin yapabilecekleri (arayüz için; API yine her isteği denetler) */
  can: z.object({
    edit: z.boolean(),
    comment: z.boolean(),
    publish: z.boolean(),
    delete: z.boolean(),
    restore: z.boolean(),
  }),
});
export type Issue = z.infer<typeof issueSchema>;

export const issueListQuerySchema = z.object({
  status: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',') : []))
    .pipe(z.array(issueStatusSchema)),
  typeId: z.uuid().optional(),
  assignedToMe: z.enum(['true', 'false']).optional(),
  overdue: z.enum(['true', 'false']).optional(),
  q: z.string().trim().max(200).optional(),
  /** Silinenler (2.6b): yalnızca silinmiş Issue'lar listelenir */
  deleted: z.enum(['true', 'false']).optional(),
});
export type IssueListQuery = z.input<typeof issueListQuerySchema>;
export const issueListSchema = z.object({
  items: z.array(issueSchema),
  /** Kişinin araçtaki seviyesi (oluştur düğmesi vb.) */
  myLevel: issueLevelSchema,
});

/** Silme (2.6b); isteğe bağlı neden etkinliğe yazılır */
export const deleteIssueSchema = z.object({ reason: text(2000).optional() });

export const createCommentSchema = z.object({ body: text(10_000).min(1, 'Yorum boş olamaz') });

export const attachmentSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  sizeBytes: z.number().int(),
  contentType: z.string(),
  createdBy: userRef,
  createdAt: z.iso.datetime(),
});
export type Attachment = z.infer<typeof attachmentSchema>;

/** Kayıt akışı: etkinlik + yorum, zaman sırasıyla */
export const activityItemSchema = z.object({
  id: z.string(),
  kind: z.string(),
  actor: userRef,
  createdAt: z.iso.datetime(),
  data: z.record(z.string(), z.unknown()),
});
export const issueDetailSchema = z.object({
  issue: issueSchema,
  attachments: z.array(attachmentSchema),
  activity: z.array(activityItemSchema),
});
export type IssueDetail = z.infer<typeof issueDetailSchema>;

/** Ek yükleme (Issue'ya); dosya yükleme akışının aynısı (ADR 0009) */
export const MAX_ATTACHMENT_BYTES = 200 * 1024 * 1024;

/** Bir dosyanın (tüm sürümleri) Issue'ları – görüntüleyicide pinler (dilim 2.4) */
export const fileIssuesSchema = z.object({
  items: z.array(issueSchema),
  /** Bu dosyada Issue açabilir mi (araç seviyesi + dosyayı görme) */
  canCreate: z.boolean(),
});
export type FileIssues = z.infer<typeof fileIssuesSchema>;

/** Form ve ayarlar için tek seferde proje Issue yapılandırması (dilim 2.6a) */
// --- Şablonlar (dilim 2.6b; Forma: Issue Templates) ---

/**
 * Şablon alanları: yeni Issue formunu doldurur. Başlangıç/termin, yerleşim, yorum ve referans
 * şablonda yok (Forma; sabit tarih şablonda bayatlar).
 */
export const issueTemplateFieldsSchema = z.object({
  title: text(300),
  description: text(10_000),
  typeId: z.uuid(),
  priority: issuePrioritySchema.nullable(),
  assignee: principalRef.nullable(),
  watchers: z.array(principalRef).max(100),
  locationDetail: text(500),
  rootCauseId: z.uuid().nullable(),
  custom: z.record(z.uuid(), customValueSchema),
});
export const issueTemplateSchema = issueTemplateFieldsSchema.extend({
  id: z.uuid(),
  name: z.string(),
  active: z.boolean(),
});
export type IssueTemplate = z.infer<typeof issueTemplateSchema>;
const templateBase = issueTemplateFieldsSchema.extend({
  name: folderNameSchema.max(100),
  active: z.boolean(),
});
/** Güncelleme: verilen alanlar değişir (varsayılan yok; PATCH diğerlerini ezmez) */
export const updateIssueTemplateSchema = templateBase
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Değişiklik yok');
export type UpdateIssueTemplateInput = z.infer<typeof updateIssueTemplateSchema>;
const f = issueTemplateFieldsSchema.shape;
export const createIssueTemplateSchema = templateBase.extend({
  active: z.boolean().default(true),
  title: f.title.default(''),
  description: f.description.default(''),
  priority: f.priority.default(null),
  assignee: f.assignee.default(null),
  watchers: f.watchers.default([]),
  locationDetail: f.locationDetail.default(''),
  rootCauseId: f.rootCauseId.default(null),
  custom: f.custom.default({}),
});
export type CreateIssueTemplateInput = z.input<typeof createIssueTemplateSchema>;

export const issueConfigSchema = z.object({
  categories: z.array(issueCategorySchema),
  activeStatuses: z.array(issueStatusSchema),
  rootCauses: z.array(rootCauseCategorySchema),
  customFields: z.array(customFieldSchema),
  /** Kişinin görebildiği tipler (2.6b); null = tümü. Yeni Issue yalnızca bunlarla açılır */
  visibleTypeIds: z.array(z.uuid()).nullable(),
  /** Yöneticiye hepsi; diğerlerine etkin ve tipi görünen şablonlar */
  templates: z.array(issueTemplateSchema),
});
export type IssueConfig = z.infer<typeof issueConfigSchema>;

export const setActiveStatusesSchema = z.object({
  active: z.array(issueStatusSchema).min(1),
});
