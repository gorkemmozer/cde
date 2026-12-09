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
let other: string;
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
  other = (await mk('o', true)).id;
  projectId = (
    await db.project.create({ data: { name: 'E-posta', code: `EM-${run}`, createdById: verified } })
  ).id;
  // Gönderim anında üyelik denetlenir (2.12 bulgu 7): alıcılar projenin üyesi
  await db.projectMember.createMany({
    data: [
      { projectId, userId: verified, isAdmin: true },
      { projectId, userId: unverified, isAdmin: false },
    ],
  });
});

afterAll(async () => {
  await db.notificationSettings.deleteMany({
    where: { userId: { in: [verified, unverified, other] } },
  });
  await db.project.deleteMany({ where: { id: projectId } });
  await db.user.deleteMany({ where: { id: { in: [verified, unverified, other] } } });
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
    expect(sent.at(-1)?.subject).toBe('[APC] Daily summary: 2 notifications');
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
    expect(body.messages[0]?.Subject).toBe(`[APC] P · Issue #9 Mailpit ${run}: assigned to you`);
    expect(body.messages[0]?.To[0]?.Address).toBe(`em-v-${run}@em.test`);
  });
});

describe('gönderim anında erişim denetimi (2.12 bulgu 7)', () => {
  const memberOther = (isAdmin = false) =>
    db.projectMember.upsert({
      where: { projectId_userId: { projectId, userId: other } },
      create: { projectId, userId: other, isAdmin },
      update: { isAdmin },
    });
  const removeOther = () => db.projectMember.deleteMany({ where: { projectId, userId: other } });

  it('projeden çıkarılan kişiye ve arşivlenen projede gönderilmez', async () => {
    await memberOther();
    const n = await note(other);
    await removeOther();
    expect(await processEmail(db, fake, config.APP_URL, n.id)).toBe('skipped');
    expect((await db.notification.findUniqueOrThrow({ where: { id: n.id } })).emailPending).toBe(
      false,
    );
    const m = await note(verified);
    await db.project.update({ where: { id: projectId }, data: { archivedAt: new Date() } });
    try {
      expect(await processEmail(db, fake, config.APP_URL, m.id)).toBe('skipped');
    } finally {
      await db.project.update({ where: { id: projectId }, data: { archivedAt: null } });
    }
  });

  it('kayıt bildirimi: izleyicilikten çıkarılan ya da kayıt silinince gönderilmez', async () => {
    await memberOther();
    const record = await db.record.create({
      data: {
        projectId,
        tool: 'issues',
        number: Math.floor(Math.random() * 1e6),
        title: `Kayıt ${run}`,
        status: 'open',
        createdById: verified,
        publishedAt: new Date(),
        participants: {
          create: [{ kind: 'watcher', principalType: 'member', principalId: other }],
        },
      },
    });
    const a = await note(other, { recordId: record.id });
    expect(await processEmail(db, fake, config.APP_URL, a.id)).toBe('sent');
    await db.recordParticipant.deleteMany({ where: { recordId: record.id } });
    const b = await note(other, { recordId: record.id });
    expect(await processEmail(db, fake, config.APP_URL, b.id)).toBe('skipped');
    // Kaydı görebilen ("Tüm görünürlük") ama artık ilgili olmayan kişiye de gitmez: bildirim
    // yalnızca ilgililere (oluşturan, atanan, izleyici) yazılır
    await db.toolPermission.create({
      data: {
        projectId,
        tool: 'issues',
        principalType: 'member',
        principalId: other,
        level: 'full',
      },
    });
    const b2 = await note(other, { recordId: record.id });
    expect(await processEmail(db, fake, config.APP_URL, b2.id)).toBe('skipped');
    await db.toolPermission.deleteMany({ where: { projectId, principalId: other } });
    // Oluşturan her zaman ilgili; kayıt silinince ona da gitmez
    const c = await note(verified, { recordId: record.id });
    await db.record.update({ where: { id: record.id }, data: { deletedAt: new Date() } });
    expect(await processEmail(db, fake, config.APP_URL, c.id)).toBe('skipped');
  });

  it('dosya bildirimi: klasör yetkisi kalkınca gönderilmez; günlük özet yalnız açık olanı içerir', async () => {
    await memberOther();
    const folder = await db.folder.create({
      data: { projectId, name: `Klasör ${run}`, createdById: verified },
    });
    const file = (over: Record<string, unknown> = {}) =>
      note(other, {
        kind: 'file.added',
        data: {
          folderId: folder.id,
          folderName: 'K',
          projectName: 'P',
          actorName: 'A',
          count: 1,
          names: ['A-101.pdf'],
        },
        ...over,
      });
    const hidden = await file();
    expect(await processEmail(db, fake, config.APP_URL, hidden.id)).toBe('skipped');
    await db.folderPermission.create({
      data: { folderId: folder.id, principalType: 'member', principalId: other, level: 'view' },
    });
    const open = await file();
    expect(await processEmail(db, fake, config.APP_URL, open.id)).toBe('sent');

    // Özet: biri açık (kayıtsız bildirim), biri yetkisi kalkmış klasörde
    const at = new Date('2026-12-05T05:30:00Z');
    await db.notificationSettings.upsert({
      where: { userId: other },
      create: { userId: other, digestHour: 8 },
      update: { digestHour: 8, lastDigestAt: null },
    });
    const ok = await note(other, { emailDigest: true });
    const gone = await file({ emailDigest: true });
    await db.folderPermission.deleteMany({ where: { folderId: folder.id } });
    const before = sent.length;
    expect(await sendDigests(db, fake, 'https://cde.test', at)).toBe(1);
    expect(sent.length).toBe(before + 1);
    expect(sent.at(-1)?.subject).toBe('[APC] Daily summary: 1 notification');
    const rows = await db.notification.findMany({ where: { id: { in: [ok.id, gone.id] } } });
    const row = (id: string) => rows.find((r) => r.id === id);
    expect(row(ok.id)?.emailedAt).not.toBeNull();
    expect(row(gone.id)).toMatchObject({ emailPending: false, emailedAt: null });
  });
});
