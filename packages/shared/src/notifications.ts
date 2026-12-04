import { z } from 'zod';
import { toolSchema } from './tools.js';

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

/** Kişinin araç başına e-posta tercihi (kayıt yoksa açık) */
export const notificationPrefsSchema = z.object({ issues: z.object({ email: z.boolean() }) });
export type NotificationPrefs = z.infer<typeof notificationPrefsSchema>;
export const setNotificationPrefSchema = z.object({ tool: toolSchema, email: z.boolean() });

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
