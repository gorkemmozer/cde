// Klasör aboneliği ve dosya etkinlikleri (dilim 2.10b, ADR 0021; Forma: Subscribe to Folder,
// View File Activities).
import { z } from 'zod';

// --- Klasör aboneliği ---

export const subscribeFolderSchema = z.object({ includeSubfolders: z.boolean() });
export type SubscribeFolderInput = z.infer<typeof subscribeFolderSchema>;

export const folderSubscriptionSchema = z.object({
  /** Bu klasöre doğrudan abonelik (yoksa null) */
  own: z.object({ includeSubfolders: z.boolean() }).nullable(),
  /** Bu klasörü kapsayan üst klasör aboneliği ("bu klasör ve alt klasörleri") */
  inheritedFrom: z.object({ id: z.uuid(), name: z.string() }).nullable(),
});
export type FolderSubscription = z.infer<typeof folderSubscriptionSchema>;

/** Bir dosya eklendi bildirimi: aynı kişiye, aynı klasörde kısa sürede eklenenler birleşir */
export const FILE_NOTIFICATION_KIND = 'file.added';
/** Birleştirme penceresi; e-posta bundan sonra gönderilir (pencere kapanınca liste tamamdır) */
export const FILE_NOTIFICATION_WINDOW_MS = 50_000;
export const FILE_EMAIL_DELAY_MS = 60_000;
/** Bildirimde adı saklanan en çok dosya (sayı ayrıca tutulur) */
export const FILE_NOTIFICATION_MAX_NAMES = 20;

export const fileNotificationDataSchema = z.object({
  projectName: z.string(),
  actorId: z.uuid(),
  actorName: z.string(),
  folderId: z.uuid(),
  folderName: z.string(),
  count: z.number().int().min(1),
  files: z.array(
    z.object({ documentId: z.uuid(), name: z.string(), versionNumber: z.number().int() }),
  ),
});
export type FileNotificationData = z.infer<typeof fileNotificationDataSchema>;

/** "Ali – Paftalar klasörüne A-101.pdf (v2) eklendi" / "… 12 dosya eklendi" */
export function fileNotificationText(data: unknown): string {
  const d = fileNotificationDataSchema.safeParse(data);
  if (!d.success) return 'Klasöre dosya eklendi';
  const { actorName, folderName, count, files } = d.data;
  const first = files[0];
  const what =
    count === 1 && first
      ? `${first.name}${first.versionNumber > 1 ? ` (v${first.versionNumber})` : ''}`
      : `${count} dosya`;
  return `${actorName} – ${folderName} klasörüne ${what} eklendi`;
}

// --- Dosya etkinlikleri ---

/** Dosyanın etkinlik listesinde gösterilen denetim kaydı eylemleri ve Türkçe adları */
export const FILE_ACTIVITY_LABELS = {
  'version.create': 'Sürüm yüklendi',
  'document.copy': 'Kopyalandı',
  'version.restore': 'Önceki sürüm güncel yapıldı',
  'document.rename': 'Yeniden adlandırıldı',
  'document.move': 'Taşındı',
  'document.lock': 'Kilitlendi',
  'document.unlock': 'Kilidi açıldı',
  'document.delete': 'Silindi',
  'document.restore': 'Geri yüklendi',
  'document.attributes': 'Öznitelikler güncellendi',
  'version.view': 'Görüntülendi',
  'version.download': 'İndirildi',
  'version.export': 'Dışa aktarıldı',
} as const;
export type FileActivityAction = keyof typeof FILE_ACTIVITY_LABELS;
export const FILE_ACTIVITY_ACTIONS = Object.keys(FILE_ACTIVITY_LABELS) as FileActivityAction[];
export const fileActivityActionSchema = z.enum(
  FILE_ACTIVITY_ACTIONS as [FileActivityAction, ...FileActivityAction[]],
);

/** Listede en çok bu kadar (en yeniler) döner; fazlası `truncated` */
export const FILE_ACTIVITY_LIMIT = 2000;

export const fileActivitySchema = z.object({
  id: z.string(),
  at: z.iso.datetime(),
  action: fileActivityActionSchema,
  actor: z.object({ id: z.uuid(), name: z.string() }),
  versionNumber: z.number().int().nullable(),
  /** Eyleme göre: ad değişikliği (eski/yeni ad), taşıma (klasör adları; görmediği klasör null) */
  from: z.string().nullable(),
  to: z.string().nullable(),
  attributes: z.array(z.string()),
});
export type FileActivity = z.infer<typeof fileActivitySchema>;

export const fileActivityListSchema = z.object({
  items: z.array(fileActivitySchema),
  truncated: z.boolean(),
});
export type FileActivityList = z.infer<typeof fileActivityListSchema>;

/** Etkinliğin ayrıntı metni (liste ve CSV) */
export function fileActivityDetail(a: FileActivity): string {
  const quoted = (s: string | null) => (s === null ? 'gizli klasör' : `"${s}"`);
  switch (a.action) {
    case 'document.rename':
      return `${quoted(a.from)} → ${quoted(a.to)}`;
    case 'document.move':
      return `${quoted(a.from)} → ${quoted(a.to)}`;
    case 'document.attributes':
      return a.attributes.join(', ');
    case 'version.restore':
      return a.from ? `v${a.from} sürümünden` : '';
    default:
      return '';
  }
}

export type ActivityPeriod = 'week' | 'month' | 'quarter' | 'older';
export const ACTIVITY_PERIOD_LABELS: Record<ActivityPeriod, string> = {
  week: 'Son 7 gün',
  month: 'Son 30 gün',
  quarter: 'Son 3 ay',
  older: 'Daha eski',
};
const DAY = 86_400_000;
/** Forma'daki gruplar: son 7 gün, son 30 gün, son 3 ay, daha eski */
export function activityPeriod(at: string, now: Date = new Date()): ActivityPeriod {
  const age = now.getTime() - new Date(at).getTime();
  if (age < 7 * DAY) return 'week';
  if (age < 30 * DAY) return 'month';
  if (age < 90 * DAY) return 'quarter';
  return 'older';
}

export interface FileActivityFilter {
  actorIds?: readonly string[];
  actions?: readonly FileActivityAction[];
  /** YYYY-MM-DD, dahil (yerel gün) */
  from?: string | null;
  to?: string | null;
}

const localDay = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export function matchFileActivity(a: FileActivity, f: FileActivityFilter): boolean {
  if (f.actorIds?.length && !f.actorIds.includes(a.actor.id)) return false;
  if (f.actions?.length && !f.actions.includes(a.action)) return false;
  const day = localDay(a.at);
  if (f.from && day < f.from) return false;
  if (f.to && day > f.to) return false;
  return true;
}
