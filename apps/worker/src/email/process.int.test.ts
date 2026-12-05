// Bildirim e-postası gönderimi (ADR 0013, dilim 2.2) – gerçek PostgreSQL; SMTP olarak Mailpit.
import { randomUUID } from 'node:crypto';
import { createPrisma } from '@cde/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';
import {
  localHour,
  processEmail,
  sendDigests,
  sweepPendingEmails,
  type MailSender,
} from './process.js';
import { createSmtpSender } from './smtp.js';

const config = loadConfig();
const db = createPrisma(config.DATABASE_URL);
const run = randomUUID().slice(0, 8);
const MAILPIT = `http://${config.SMTP_HOST}:${process.env.MAILPIT_UI_PORT ?? '8025'}`;
let verified: string;
let unverified: string;
let projectId: string;

const sent: { to: string; subject: string }[] = [];
const fake: MailSender = {
  async send(m) {
    sent.push({ to: m.to, subject: m.subject });
  },
};
const note = (userId: string, over: Record<string, unknown> = {}) =>
  db.notification.create({
    data: {
      userId,
      projectId,
      kind: 'record.assigned',
      data: { tool: 'issues', number: 7, title: `Test ${run}`, projectName: 'P', actorName: 'A' },
      emailPending: true,
      ...over,
    },
  });

beforeAll(async () => {
  const mk = (suffix: string, emailVerified: boolean) =>
    db.user.create({
      data: {
        keycloakSub: `em-${run}-${suffix}`,
        username: `em-${suffix}-${run}`,
        email: `em-${suffix}-${run}@em.test`,
        emailVerified,
      },
    });
  verified = (await mk('v', true)).id;
  unverified = (await mk('u', false)).id;
  projectId = (
    await db.project.create({ data: { name: 'E-posta', code: `EM-${run}`, createdById: verified } })
  ).id;
});

afterAll(async () => {
  await db.notificationSettings.deleteMany({ where: { userId: { in: [verified, unverified] } } });
  await db.project.deleteMany({ where: { id: projectId } });
  await db.user.deleteMany({ where: { id: { in: [verified, unverified] } } });
  await db.$disconnect();
});

describe('processEmail', () => {
  it('gönderir, emailedAt yazar; ikinci kez göndermez (idempotent)', async () => {
    const n = await note(verified);
    expect(await processEmail(db, fake, config.APP_URL, n.id)).toBe('sent');
    expect(await processEmail(db, fake, config.APP_URL, n.id)).toBe('skipped');
    expect(sent.filter((m) => m.to === `em-v-${run}@em.test`)).toHaveLength(1);
    const after = await db.notification.findUniqueOrThrow({ where: { id: n.id } });
    expect(after).toMatchObject({ emailPending: false });
    expect(after.emailedAt).not.toBeNull();
  });

  it('doğrulanmamış adrese göndermez ve isteği kapatır', async () => {
    const n = await note(unverified);
    expect(await processEmail(db, fake, config.APP_URL, n.id)).toBe('skipped');
    expect(sent.some((m) => m.to.startsWith('em-u-'))).toBe(false);
    expect((await db.notification.findUniqueOrThrow({ where: { id: n.id } })).emailPending).toBe(
      false,
    );
  });

  it('gönderim hatası işi başarısız yapar, bildirim beklemede kalır (yeniden denenir)', async () => {
    const n = await note(verified);
    const broken: MailSender = { send: () => Promise.reject(new Error('SMTP kapalı')) };
    await expect(processEmail(db, broken, config.APP_URL, n.id)).rejects.toThrow('SMTP kapalı');
    expect((await db.notification.findUniqueOrThrow({ where: { id: n.id } })).emailPending).toBe(
      true,
    );
  });

  it('tarama yalnızca 1 dakikadan eski bekleyenleri kuyruklar', async () => {
    const old = await note(verified, { createdAt: new Date(Date.now() - 5 * 60_000) });
    const fresh = await note(verified);
    const queued: string[] = [];
    await sweepPendingEmails(db, async (id) => void queued.push(id));
    expect(queued).toContain(old.id);
    expect(queued).not.toContain(fresh.id);
  });

  it('günlük özettekiler tek tek gönderilmez, taramaya girmez', async () => {
    const d = await note(verified, {
      emailDigest: true,
      createdAt: new Date(Date.now() - 5 * 60_000),
    });
    expect(await processEmail(db, fake, 'https://cde.test', d.id)).toBe('skipped');
    const queued: string[] = [];
    await sweepPendingEmails(db, async (id) => void queued.push(id));
    expect(queued).not.toContain(d.id);
  });

  it('günlük özet: saatinde tek e-posta, ikinci kez göndermez; saati değilse göndermez', async () => {
    const at = new Date('2026-12-05T05:30:00Z'); // İstanbul 08:30
    expect(localHour(at)).toBe(8);
    await db.notification.updateMany({
      where: { userId: verified, emailPending: true },
      data: { emailPending: false },
    });
    await db.notificationSettings.upsert({
      where: { userId: verified },
      create: { userId: verified, issues: 'daily', digestHour: 8 },
      update: { issues: 'daily', digestHour: 8, lastDigestAt: null },
    });
    const a = await note(verified, { emailDigest: true });
    const b = await note(verified, { emailDigest: true });
    const before = sent.length;
    // Saati değil (İstanbul 09:30)
    expect(await sendDigests(db, fake, 'https://cde.test', new Date('2026-12-05T06:30:00Z'))).toBe(
      0,
    );
    expect(await sendDigests(db, fake, 'https://cde.test', at)).toBe(1);
    expect(sent.length).toBe(before + 1);
    expect(sent.at(-1)?.subject).toBe('[CDE] Günlük özet: 2 bildirim');
    const rows = await db.notification.findMany({ where: { id: { in: [a.id, b.id] } } });
    expect(rows.every((r) => !r.emailPending && r.emailedAt)).toBe(true);
    // Aynı saat içinde yeni bildirim gelse de ikinci özet ertesi güne kalır
    await note(verified, { emailDigest: true });
    expect(await sendDigests(db, fake, 'https://cde.test', new Date(at.getTime() + 600_000))).toBe(
      0,
    );
  });

  it('gerçek SMTP (Mailpit) ile gider', async () => {
    const n = await note(verified, {
      data: {
        tool: 'issues',
        number: 9,
        title: `Mailpit ${run}`,
        projectName: 'P',
        actorName: 'A',
      },
    });
    expect(await processEmail(db, createSmtpSender(config), config.APP_URL, n.id)).toBe('sent');
    const res = await fetch(
      `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`Mailpit ${run}`)}`,
    );
    const body = (await res.json()) as {
      messages: { Subject: string; To: { Address: string }[] }[];
    };
    expect(body.messages[0]?.Subject).toBe(`[CDE] P · Issue #9 Mailpit ${run}: size atandı`);
    expect(body.messages[0]?.To[0]?.Address).toBe(`em-v-${run}@em.test`);
  });
});
