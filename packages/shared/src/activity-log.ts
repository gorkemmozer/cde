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
  files: 'Dosyalar',
  folders: 'Klasörler',
  permissions: 'Yetkiler',
  members: 'Üyeler',
  issues: 'Issues',
  rfis: 'RFI',
  markups: 'İşaretlemeler',
  downloads: 'İndirme ve dışa aktarma',
  settings: 'Proje ayarları',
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

/** Bilinen eylemlerin Türkçe adı; bilinmeyen eylem olduğu gibi gösterilir */
export const ACTIVITY_ACTION_LABELS: Record<string, string> = {
  'project.create': 'Proje oluşturuldu',
  'project.archive': 'Proje arşivlendi',
  'project.update': 'Proje ayarları değişti',
  'member.add': 'Üye eklendi',
  'member.update': 'Üye güncellendi',
  'member.remove': 'Üye çıkarıldı',
  'company.create': 'Şirket oluşturuldu',
  'role.create': 'Rol oluşturuldu',
  'folder.create': 'Klasör oluşturuldu',
  'folder.rename': 'Klasör yeniden adlandırıldı',
  'folder.move': 'Klasör taşındı',
  'folder.delete': 'Klasör silindi',
  'folder.restore': 'Klasör geri yüklendi',
  'folder.attributes': 'Klasör öznitelikleri değişti',
  'folder.subscribe': 'Klasöre abone olundu',
  'folder.unsubscribe': 'Klasör aboneliği bırakıldı',
  'folder.permission.set': 'Klasör yetkisi verildi',
  'folder.permission.remove': 'Klasör yetkisi kaldırıldı',
  'tool.permission.set': 'Araç yetkisi verildi',
  'tool.permission.remove': 'Araç yetkisi kaldırıldı',
  'upload.start': 'Yükleme başladı',
  'upload.abort': 'Yükleme iptal edildi',
  'upload.reject': 'Yükleme reddedildi',
  'upload.expire': 'Yükleme zaman aşımına uğradı',
  'version.create': 'Sürüm yüklendi',
  'version.restore': 'Önceki sürüm güncel yapıldı',
  'version.view': 'Görüntülendi',
  'version.download': 'İndirildi',
  'version.export': 'Dışa aktarıldı',
  'document.copy': 'Dosya kopyalandı',
  'document.rename': 'Dosya yeniden adlandırıldı',
  'document.move': 'Dosya taşındı',
  'document.lock': 'Dosya kilitlendi',
  'document.unlock': 'Dosya kilidi açıldı',
  'document.delete': 'Dosya silindi',
  'document.restore': 'Dosya geri yüklendi',
  'document.attributes': 'Dosya öznitelikleri değişti',
  'file_attribute.create': 'Öznitelik oluşturuldu',
  'file_attribute.update': 'Öznitelik güncellendi',
  'file_attribute.delete': 'Öznitelik silindi',
  'download.ticket': 'İndirme hazırlandı',
  'download.zip': 'ZIP indirildi',
  'download.pdf_export': 'PDF dışa aktarıldı',
  'markup.create': 'İşaretleme eklendi',
  'markup.update': 'İşaretleme değişti',
  'markup.delete': 'İşaretleme silindi',
  'markup.publish': 'İşaretleme yayımlandı',
  'markup.unpublish': 'İşaretleme yayımdan kaldırıldı',
  'stamp_template.create': 'Damga şablonu oluşturuldu',
  'stamp_template.update': 'Damga şablonu değişti',
  'stamp_template.delete': 'Damga şablonu silindi',
  'issue.create': 'Issue oluşturuldu',
  'issue.update': 'Issue güncellendi',
  'issue.comment': 'Issue yorumu',
  'issue.delete': 'Issue silindi',
  'issue.restore': 'Issue geri yüklendi',
  'issue.export': 'Issue raporu alındı',
  'issue.bcf.import': 'BCF içe aktarıldı',
  'rfi.create': 'RFI oluşturuldu',
  'rfi.update': 'RFI güncellendi',
  'rfi.transition': 'RFI durumu değişti',
  'rfi.respond': 'RFI yanıtlandı',
  'rfi.skip': 'RFI inceleyeni atlandı',
  'rfi.comment': 'RFI yorumu',
  'rfi.reference': "RFI'ya dosya bağlandı",
  'rfi.unreference': "RFI'dan dosya bağı kaldırıldı",
  'rfi.settings': 'RFI ayarları değişti',
  'rfi.export': 'RFI raporu alındı',
  'rfi_field.create': 'RFI özel alanı eklendi',
  'rfi_field.update': 'RFI özel alanı değişti',
  'rfi_type.create': 'RFI tipi oluşturuldu',
  'rfi_type.update': 'RFI tipi değişti',
  'attachment.create': 'Ek eklendi',
  'attachment.delete': 'Ek silindi',
  'notification.preference': 'Bildirim tercihi değişti',
  'activity.export': 'İşlem kaydı dışa aktarıldı',
  'location.create': 'Konum eklendi',
  'location.update': 'Konum değişti',
  'location.delete': 'Konum silindi',
  'location.import': 'Konumlar içe aktarıldı',
};
export const activityLabel = (action: string) =>
  ACTIVITY_ACTION_LABELS[action] ?? (action.startsWith('issue.') ? 'Issue ayarı değişti' : action);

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
    return `Seviye: ${(FOLDER_LEVEL_LABELS as Record<string, string>)[level] ?? level}`;
  if (action === 'tool.permission.set' && level)
    return `Seviye: ${(TOOL_LEVEL_LABELS.issues as Record<string, string>)[level] ?? level}`;
  if (action === 'document.unlock' && d.reason === 'member_removed')
    return 'Üye projeden çıkarıldığı için';
  if ((action === 'download.zip' || action === 'download.pdf_export') && num(d.files) !== null)
    return `${num(d.files)} dosya`;
  if (action === 'member.remove' && num(d.unlocked)) return `${num(d.unlocked)} kilit açıldı`;
  if (action === 'issue.delete' && str(d.reason)) return `Neden: ${str(d.reason)}`;
  return null;
}
