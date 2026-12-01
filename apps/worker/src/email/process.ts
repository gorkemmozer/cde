import type { PrismaClient } from '@cde/db';
import { composeNotificationMail } from './compose.js';

export interface MailSender {
  send(mail: { to: string; subject: string; text: string; html: string }): Promise<void>;
}

/**
 * Bildirim e-postasını gönderir (ADR 0013). İdempotent: gönderilmiş veya artık istenmeyen bildirim
 * atlanır; e-postası olmayan kişide istek kapatılır. Gönderim hatası işi başarısız yapar (BullMQ
 * yeniden dener).
 */
export async function processEmail(
  db: PrismaClient,
  sender: MailSender,
  appUrl: string,
  notificationId: string,
): Promise<'sent' | 'skipped'> {
  const n = await db.notification.findUnique({
    where: { id: notificationId },
    include: { user: { select: { email: true, emailVerified: true } } },
  });
  if (!n || !n.emailPending || n.emailedAt) return 'skipped';
  // Doğrulanmamış adrese bildirim gönderilmez (1.8a: üye eşleşmesi de doğrulanmış e-postayla)
  if (!n.user.email || !n.user.emailVerified) {
    await db.notification.update({ where: { id: n.id }, data: { emailPending: false } });
    return 'skipped';
  }
  const mail = composeNotificationMail(
    {
      kind: n.kind,
      projectId: n.projectId,
      recordId: n.recordId,
      data: (n.data ?? {}) as Record<string, unknown>,
    },
    appUrl,
  );
  await sender.send({ to: n.user.email, ...mail });
  await db.notification.update({
    where: { id: n.id },
    data: { emailPending: false, emailedAt: new Date() },
  });
  return 'sent';
}

/** Kuyruğa eklenememiş (veya kaybolmuş) bekleyen e-postaları yeniden kuyruklar */
export async function sweepPendingEmails(
  db: PrismaClient,
  enqueue: (notificationId: string) => Promise<void>,
  olderThanMs = 60_000,
): Promise<number> {
  const pending = await db.notification.findMany({
    where: {
      emailPending: true,
      emailedAt: null,
      createdAt: { lt: new Date(Date.now() - olderThanMs) },
    },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
    take: 500,
  });
  for (const p of pending) await enqueue(p.id);
  return pending.length;
}
