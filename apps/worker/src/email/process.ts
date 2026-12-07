import { canStillReceive } from '@cde/access';
import type { PrismaClient } from '@cde/db';
import { DEFAULT_TIME_ZONE } from '@cde/shared';
import { composeDigestMail, composeNotificationMail } from './compose.js';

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
  // Günlük özettekiler tek tek gönderilmez (`sendDigests`)
  if (!n || !n.emailPending || n.emailedAt || n.emailDigest) return 'skipped';
  // Doğrulanmamış adrese bildirim gönderilmez (1.8a: üye eşleşmesi de doğrulanmış e-postayla)
  if (!n.user.email || !n.user.emailVerified) {
    await db.notification.update({ where: { id: n.id }, data: { emailPending: false } });
    return 'skipped';
  }
  // Yazıldıktan sonra erişim kalkmış olabilir (projeden çıkarma, izleyicilikten çıkarma, klasör
  // yetkisi, arşiv): içerik artık açık değilse gönderilmez (2.12 bulgu 7)
  if (!(await canStillReceive(db, n))) {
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
      emailDigest: false,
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

/** Saat diliminde yerel saat (0–23) */
export function localHour(at: Date, timeZone = DEFAULT_TIME_ZONE) {
  return Number(
    new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(at),
  );
}

/**
 * Günlük özet (2.11b): özet saati gelmiş ve son 20 saatte özet almamış kişilere bekleyen özet
 * bildirimlerini tek e-postada gönderir. İdempotent: gönderilenler işaretlenir, `lastDigestAt` yazılır;
 * gönderim hatasında hiçbir şey işaretlenmez (sonraki taramada yeniden denenir).
 */
export async function sendDigests(
  db: PrismaClient,
  sender: MailSender,
  appUrl: string,
  now = new Date(),
): Promise<number> {
  const hour = localHour(now);
  const pending = await db.notification.findMany({
    where: { emailPending: true, emailDigest: true, emailedAt: null },
    select: { userId: true },
    distinct: ['userId'],
  });
  let sent = 0;
  for (const { userId } of pending) {
    const settings = await db.notificationSettings.findUnique({ where: { userId } });
    const due =
      (settings?.digestHour ?? 8) === hour &&
      (!settings?.lastDigestAt || now.getTime() - settings.lastDigestAt.getTime() > 20 * 3_600_000);
    if (!due) continue;
    const user = await db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true, emailVerified: true },
    });
    const items = await db.notification.findMany({
      where: { userId, emailPending: true, emailDigest: true, emailedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    if (!items.length) continue;
    const ids = items.map((n) => n.id);
    // Özet 24 saate kadar gecikir: her bildirim gönderim anında yeniden denetlenir (2.12 bulgu 7)
    const deliverable = [];
    for (const n of items) if (await canStillReceive(db, n)) deliverable.push(n);
    if (user.email && user.emailVerified && deliverable.length) {
      const mail = composeDigestMail(
        deliverable.map((n) => ({
          kind: n.kind,
          projectId: n.projectId,
          recordId: n.recordId,
          data: (n.data ?? {}) as Record<string, unknown>,
        })),
        appUrl,
      );
      await sender.send({ to: user.email, ...mail });
      sent++;
    }
    await db.$transaction([
      db.notification.updateMany({
        where: { id: { in: ids } },
        data: { emailPending: false },
      }),
      db.notification.updateMany({
        where: { id: { in: deliverable.map((n) => n.id) } },
        data: { emailedAt: user.email && user.emailVerified ? now : null },
      }),
      db.notificationSettings.upsert({
        where: { userId },
        create: { userId, lastDigestAt: now },
        update: { lastDigestAt: now },
      }),
    ]);
  }
  return sent;
}
