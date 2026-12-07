// Kişinin bildirim e-postası modu (dilim 2.11b, ADR 0027): konu başına anında / günlük özet / kapalı,
// projede e-posta kapalıysa hiçbiri. Ayar satırı yoksa anında; Issues için eski
// `notification_preferences` (2.2) kapalıysa kapalı sayılır.
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  emailModeSchema,
  type EmailMode,
  type NotificationSettings,
  type NotificationTopic,
} from '@cde/shared';
import type { Prisma, PrismaClient } from '@cde/db';

type Db = PrismaClient | Prisma.TransactionClient;

export async function loadNotificationSettings(
  db: Db,
  userId: string,
): Promise<NotificationSettings> {
  const [row, legacy] = await Promise.all([
    db.notificationSettings.findUnique({ where: { userId } }),
    db.notificationPreference.findUnique({
      where: { userId_tool: { userId, tool: 'issues' } },
    }),
  ]);
  if (row)
    return {
      issues: emailModeSchema.catch('immediate').parse(row.issues),
      rfis: emailModeSchema.catch('immediate').parse(row.rfis),
      files: emailModeSchema.catch('immediate').parse(row.files),
      digestHour: row.digestHour,
    };
  return {
    ...DEFAULT_NOTIFICATION_SETTINGS,
    ...(legacy && !legacy.email ? { issues: 'off' as const } : {}),
  };
}

/** Alıcıların bu konudaki e-posta modu; proje e-postası kapalıysa hepsi `off` */
export async function emailModes(
  db: Db,
  projectId: string,
  userIds: string[],
  topic: NotificationTopic,
): Promise<Map<string, EmailMode>> {
  const project = await db.project.findUnique({
    where: { id: projectId },
    select: { emailNotifications: true },
  });
  const modes = new Map<string, EmailMode>();
  if (!project?.emailNotifications) {
    for (const id of userIds) modes.set(id, 'off');
    return modes;
  }
  const [rows, legacy] = await Promise.all([
    db.notificationSettings.findMany({ where: { userId: { in: userIds } } }),
    topic === 'issues'
      ? db.notificationPreference.findMany({
          where: { userId: { in: userIds }, tool: 'issues', email: false },
        })
      : Promise.resolve([]),
  ]);
  const legacyOff = new Set(legacy.map((p) => p.userId));
  for (const id of userIds) {
    const row = rows.find((r) => r.userId === id);
    const mode = row
      ? emailModeSchema.catch('immediate').parse(row[topic])
      : legacyOff.has(id)
        ? 'off'
        : 'immediate';
    modes.set(id, mode);
  }
  return modes;
}

/** Bildirim satırının e-posta alanları */
export const emailFields = (mode: EmailMode | undefined) => ({
  emailPending: mode !== 'off' && mode !== undefined,
  emailDigest: mode === 'daily',
});
