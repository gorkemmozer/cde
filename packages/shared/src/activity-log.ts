// Proje işlem kaydı ekranı (dilim 2.11a, ADR 0025): `audit_logs` kayıtlarının proje yöneticisine
// gösterimi, süzgeç ve CSV. Kayıtlar her değişiklikte zaten yazılıyor (ADR 0008).
import { z } from 'zod';
import { FOLDER_LEVEL_LABELS } from './permissions.js';
import { TOOL_LEVEL_LABELS } from './tools.js';

export const ACTIVITY_CATEGORIES = [
  'files',
  'folders',
  'permissions',
  'members',
  'issues',
  'rfis',
  'markups',
  'downloads',
  'settings',
] as const;
export const activityCategorySchema = z.enum(ACTIVITY_CATEGORIES);
export type ActivityCategory = z.infer<typeof activityCategorySchema>;

export const ACTIVITY_CATEGORY_LABELS: Record<ActivityCategory, string> = {
  files: 'Files',
  folders: 'Folders',
  permissions: 'Permissions',
  members: 'People',
  issues: 'Issues',
  rfis: 'RFIs',
  markups: 'Markups',
  downloads: 'Downloads and exports',
  settings: 'Project settings',
};

/**
 * Kategorinin eylem önekleri (veritabanında `startsWith` ile süzülür). Sıra önemli: daha uzun önek
 * önce (ör. `folder.permission.` yetkidir, `folder.` klasör).
 */
export const ACTIVITY_CATEGORY_PREFIXES: Record<ActivityCategory, readonly string[]> = {
  permissions: ['folder.permission.', 'tool.permission.'],
  downloads: ['download.', 'version.download', 'version.export', 'issue.export'],
  files: [
    'document.',
    'version.',
    'upload.',
    'folder.attributes',
    'folder.subscribe',
    'folder.unsubscribe',
  ],
  folders: ['folder.'],
  members: ['member.', 'company.', 'role.'],
  issues: ['issue.', 'attachment.'],
  rfis: ['rfi.', 'rfi_type.', 'rfi_field.'],
  markups: ['markup.', 'stamp_template.'],
  settings: ['project.', 'file_attribute.', 'notification.', 'activity.', 'location.'],
};

/**
 * Veritabanı süzgeci için kategorinin önekleri ve dışlananlar: önekle başlayıp sırada **önce** gelen
 * başka bir kategoriye ait daha uzun önekler (ör. Klasörler `folder.` ama `folder.permission.`
 * Yetkiler'in). Sonuç `activityCategory` ile aynı olur.
 */
export function activityCategoryFilter(cat: ActivityCategory) {
  const order = Object.keys(ACTIVITY_CATEGORY_PREFIXES) as ActivityCategory[];
  const earlier = order.slice(0, order.indexOf(cat)).flatMap((c) => ACTIVITY_CATEGORY_PREFIXES[c]);
  return ACTIVITY_CATEGORY_PREFIXES[cat].map((prefix) => ({
    prefix,
    exclude: earlier.filter((e) => e.startsWith(prefix)),
  }));
}

/** Eylemin kategorisi: ilk eşleşen önek (önekler `ACTIVITY_CATEGORY_PREFIXES` sırasıyla) */
export function activityCategory(action: string): ActivityCategory | null {
  for (const cat of Object.keys(ACTIVITY_CATEGORY_PREFIXES) as ActivityCategory[])
    if (ACTIVITY_CATEGORY_PREFIXES[cat].some((p) => action.startsWith(p))) return cat;
  return null;
}

/** Bilinen eylemlerin adı; bilinmeyen eylem olduğu gibi gösterilir */
export const ACTIVITY_ACTION_LABELS: Record<string, string> = {
  'project.create': 'Project created',
  'project.archive': 'Project archived',
  'project.update': 'Project settings changed',
  'member.add': 'Member added',
  'member.update': 'Member updated',
  'member.remove': 'Member removed',
  'company.create': 'Company created',
  'role.create': 'Role created',
  'folder.create': 'Folder created',
  'folder.rename': 'Folder renamed',
  'folder.move': 'Folder moved',
  'folder.delete': 'Folder deleted',
  'folder.restore': 'Folder restored',
  'folder.attributes': 'Folder attributes changed',
  'folder.subscribe': 'Folder subscribed',
  'folder.unsubscribe': 'Folder unsubscribed',
  'folder.permission.set': 'Folder permission granted',
  'folder.permission.remove': 'Folder permission removed',
  'tool.permission.set': 'Tool permission granted',
  'tool.permission.remove': 'Tool permission removed',
  'upload.start': 'Upload started',
  'upload.abort': 'Upload cancelled',
  'upload.reject': 'Upload rejected',
  'upload.expire': 'Upload expired',
  'version.create': 'Version uploaded',
  'version.restore': 'Earlier version made current',
  'version.view': 'Viewed',
  'version.download': 'Downloaded',
  'version.export': 'Exported',
  'document.copy': 'File copied',
  'document.rename': 'File renamed',
  'document.move': 'File moved',
  'document.lock': 'File locked',
  'document.unlock': 'File unlocked',
  'document.delete': 'File deleted',
  'document.restore': 'File restored',
  'document.attributes': 'File attributes changed',
  'file_attribute.create': 'Attribute created',
  'file_attribute.update': 'Attribute updated',
  'file_attribute.delete': 'Attribute deleted',
  'download.ticket': 'Download prepared',
  'download.zip': 'ZIP downloaded',
  'download.pdf_export': 'PDF exported',
  'markup.create': 'Markup added',
  'markup.update': 'Markup changed',
  'markup.delete': 'Markup deleted',
  'markup.publish': 'Markup published',
  'markup.unpublish': 'Markup unpublished',
  'stamp_template.create': 'Stamp template created',
  'stamp_template.update': 'Stamp template changed',
  'stamp_template.delete': 'Stamp template deleted',
  'issue.create': 'Issue created',
  'issue.update': 'Issue updated',
  'issue.comment': 'Issue comment',
  'issue.delete': 'Issue deleted',
  'issue.restore': 'Issue restored',
  'issue.export': 'Issue report exported',
  'issue.bcf.import': 'BCF imported',
  'rfi.create': 'RFI created',
  'rfi.update': 'RFI updated',
  'rfi.transition': 'RFI status changed',
  'rfi.respond': 'RFI response',
  'rfi.skip': 'RFI reviewer skipped',
  'rfi.comment': 'RFI comment',
  'rfi.reference': 'File linked to RFI',
  'rfi.unreference': 'File unlinked from RFI',
  'rfi.settings': 'RFI settings changed',
  'rfi.export': 'RFI report exported',
  'rfi_field.create': 'RFI custom field added',
  'rfi_field.update': 'RFI custom field changed',
  'rfi_type.create': 'RFI type created',
  'rfi_type.update': 'RFI type changed',
  'attachment.create': 'Attachment added',
  'attachment.delete': 'Attachment deleted',
  'notification.preference': 'Notification preference changed',
  'activity.export': 'Activity log exported',
  'location.create': 'Location added',
  'location.update': 'Location changed',
  'location.delete': 'Location deleted',
  'location.import': 'Locations imported',
};
export const activityLabel = (action: string) =>
  ACTIVITY_ACTION_LABELS[action] ??
  (action.startsWith('issue.') ? 'Issue settings changed' : action);

/** Ekran sayfası ve CSV sınırı */
export const ACTIVITY_PAGE_SIZE = 100;
export const ACTIVITY_EXPORT_LIMIT = 50_000;

const csv = z
  .string()
  .optional()
  .transform((s) => (s ? s.split(',').filter(Boolean) : []));
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional();

/** Adres sorgusu (GET): virgüllü listeler, YYYY-MM-DD tarihler (Türkiye saatiyle gün) */
export const activityLogQuerySchema = z.object({
  actors: csv.pipe(z.array(z.uuid()).max(100)),
  categories: csv.pipe(z.array(activityCategorySchema).max(ACTIVITY_CATEGORIES.length)),
  from: day,
  to: day,
  /** Önceki sayfanın son kaydının kimliği (yeniden eskiye) */
  cursor: z
    .string()
    .regex(/^\d{1,20}$/)
    .optional(),
});
export type ActivityLogQuery = z.input<typeof activityLogQuerySchema>;

export const auditLogItemSchema = z.object({
  id: z.string(),
  at: z.iso.datetime(),
  actor: z.object({ id: z.uuid(), name: z.string() }),
  action: z.string(),
  label: z.string(),
  category: activityCategorySchema.nullable(),
  /** Hedefin adı (dosya, klasör, Issue, kişi…); bulunamazsa null */
  target: z.string().nullable(),
  details: z.string().nullable(),
});
export type AuditLogItem = z.infer<typeof auditLogItemSchema>;

export const activityLogSchema = z.object({
  items: z.array(auditLogItemSchema),
  nextCursor: z.string().nullable(),
  /** Süzgeç için: projenin üyeleri ve kayıtta adı geçenler */
  actors: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export type ActivityLog = z.infer<typeof activityLogSchema>;

const str = (v: unknown) => (typeof v === 'string' ? v : null);
const num = (v: unknown) => (typeof v === 'number' ? v : null);

/** Kayıt verisinden kısa açıklama (bilinen alanlar); yoksa null */
export function activityDetails(action: string, data: unknown): string | null {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const from = str(d.from);
  const to = str(d.to);
  if (action.endsWith('.rename') && from && to) return `"${from}" → "${to}"`;
  if (action === 'version.create' && num(d.number)) return `v${num(d.number)}`;
  if (action === 'version.restore' && num(d.from) && num(d.number))
    return `v${num(d.from)} → v${num(d.number)}`;
  const level = str(d.level);
  if (action === 'folder.permission.set' && level)
    return `Level: ${(FOLDER_LEVEL_LABELS as Record<string, string>)[level] ?? level}`;
  if (action === 'tool.permission.set' && level)
    return `Level: ${(TOOL_LEVEL_LABELS.issues as Record<string, string>)[level] ?? level}`;
  if (action === 'document.unlock' && d.reason === 'member_removed')
    return 'Member removed from the project';
  if ((action === 'download.zip' || action === 'download.pdf_export') && num(d.files) !== null)
    return `${num(d.files)} file${num(d.files) === 1 ? '' : 's'}`;
  if (action === 'member.remove' && num(d.unlocked))
    return `${num(d.unlocked)} file${num(d.unlocked) === 1 ? '' : 's'} unlocked`;
  if (action === 'issue.delete' && str(d.reason)) return `Reason: ${str(d.reason)}`;
  return null;
}
