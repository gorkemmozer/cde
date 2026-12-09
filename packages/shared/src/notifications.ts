import { z } from 'zod';

/** Uygulama içi bildirim (ADR 0013) */
export const notificationSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid().nullable(),
  recordId: z.uuid().nullable(),
  /** ör. record.assigned, record.updated, record.comment */
  kind: z.string(),
  data: z.record(z.string(), z.unknown()),
  createdAt: z.iso.datetime(),
  readAt: z.iso.datetime().nullable(),
});
export type NotificationItem = z.infer<typeof notificationSchema>;

export const notificationListSchema = z.object({
  items: z.array(notificationSchema),
  unread: z.number().int(),
});
export type NotificationList = z.infer<typeof notificationListSchema>;

// --- E-posta ayarları (2.11b, ADR 0027) ---

export const EMAIL_MODES = ['immediate', 'daily', 'off'] as const;
export const emailModeSchema = z.enum(EMAIL_MODES);
export type EmailMode = z.infer<typeof emailModeSchema>;
export const EMAIL_MODE_LABELS: Record<EmailMode, string> = {
  immediate: 'Immediately',
  daily: 'Daily digest',
  off: 'Off',
};

/** E-posta konuları: Issue ve RFI bildirimleri, klasör abonelikleri */
export const NOTIFICATION_TOPICS = ['issues', 'rfis', 'files'] as const;
export type NotificationTopic = (typeof NOTIFICATION_TOPICS)[number];
export const NOTIFICATION_TOPIC_LABELS: Record<NotificationTopic, string> = {
  issues: 'Issues',
  rfis: 'RFIs',
  files: 'Folder subscriptions',
};

export const notificationSettingsSchema = z.object({
  issues: emailModeSchema,
  rfis: emailModeSchema,
  files: emailModeSchema,
  /** Günlük özetin saati (0–23) */
  digestHour: z.number().int().min(0).max(23),
});
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;
export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  issues: 'immediate',
  rfis: 'immediate',
  files: 'immediate',
  digestHour: 8,
};
/** Verilmeyen alan değişmez (varsayılansız) */
export const updateNotificationSettingsSchema = notificationSettingsSchema
  .partial()
  .refine((b) => Object.values(b).some((v) => v !== undefined), 'Değişiklik yok');
export type UpdateNotificationSettingsInput = z.infer<typeof updateNotificationSettingsSchema>;

/** Bildirim türlerinin Türkçe metni (e-posta konusu ve zil listesi) */
export const NOTIFICATION_TEXT: Record<string, string> = {
  'record.created': 'oluşturuldu',
  'record.assigned': 'size atandı',
  'record.updated': 'güncellendi',
  'record.comment': 'yeni yorum',
  'record.watcher': 'izleyici olarak eklendiniz',
  'record.published': 'yayımlandı',
  'file.added': 'klasöre dosya eklendi',
};
