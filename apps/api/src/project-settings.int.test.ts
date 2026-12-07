// Proje ayarları, görsel, saat dilimi ve bildirim e-posta ayarları (dilim 2.11b, ADR 0027).
import { randomUUID } from 'node:crypto';
import type { ActivityLog, Project } from '@cde/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createInfraDeps } from './infra/deps.js';
import { emailModes } from './notifications/settings.js';
import { AUDIENCE, createTestKeys, ISSUER } from './test/helpers.js';

const infra = createInfraDeps(loadConfig());
const db = infra.prisma;
const run = randomUUID().slice(0, 8);
let keys: Awaited<ReturnType<typeof createTestKeys>>;
let app: ReturnType<typeof buildApp>;

type Who = 'admin' | 'ali' | 'veli';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function call(who: Who, method: Method, url: string, payload?: object) {
  const token = await keys.sign({
    sub: `ps-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: `${who}-${run}@ps.test`,
    email_verified: true,
    realm_access: { roles: who === 'admin' ? ['project-creator'] : [] },
  });
  const res = await app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${token}` },
    ...(payload ? { payload: payload as Record<string, unknown> } : {}),
  });
  return { status: res.statusCode, body: res.body ? res.json() : undefined };
}

let project: Project;
const url = () => `/projects/${project.id}`;
/** 1×1 PNG */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'ali', 'veli'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Ayar', code: `PS-${run}` })).body;
  await call('admin', 'POST', `/projects/${project.id}/members`, { email: `ali-${run}@ps.test` });
});

afterAll(async () => {
  const ids = Object.values(userId);
  const p = await db.project.findMany({ where: { createdById: { in: ids } } });
  for (const x of p) if (x.imageKey) await infra.deps.storage.delete(x.imageKey).catch(() => 0);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await infra.close();
});

describe('proje ayarları', () => {
  it('varsayılanlar; yalnızca proje yöneticisi değiştirir; verilmeyen alan değişmez', async () => {
    expect(project).toMatchObject({
      timeZone: 'Europe/Istanbul',
      type: null,
      startDate: null,
      emailNotifications: true,
      imageUpdatedAt: null,
      address: { line: null, city: null },
    });
    expect((await call('ali', 'PATCH', url(), { name: 'X' })).status).toBe(403);
    const res = await call('admin', 'PATCH', url(), {
      type: 'hospitality',
      address: {
        line: 'Göl Cd. 1',
        city: 'Bodrum',
        region: 'Muğla',
        postalCode: '48400',
        country: 'Türkiye',
      },
      startDate: '2026-01-15',
      endDate: '2027-06-30',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      name: 'Ayar',
      type: 'hospitality',
      address: { city: 'Bodrum', country: 'Türkiye' },
      startDate: '2026-01-15',
      endDate: '2027-06-30',
    });
    // Ali (üye) ayarları okur
    expect((await call('ali', 'GET', url())).body.address.city).toBe('Bodrum');
    const log = await db.auditLog.findFirst({
      where: { actorId: id('admin'), action: 'project.update' },
      orderBy: { createdAt: 'desc' },
    });
    expect(log?.data).toMatchObject({ fields: ['type', 'address', 'startDate', 'endDate'] });
  });

  it('doğrulama: tarih sırası (kayıtlı değerle), saat dilimi, kod tekilliği', async () => {
    expect((await call('admin', 'PATCH', url(), { startDate: '2028-01-01' })).status).toBe(400);
    // Yalnız bitiş: kayıtlı başlangıçla karşılaştırılır
    expect((await call('admin', 'PATCH', url(), { endDate: '2025-01-01' })).status).toBe(400);
    expect((await call('admin', 'PATCH', url(), { timeZone: 'Mars/Olympus' })).status).toBe(400);
    const other = (await call('admin', 'POST', '/projects', { name: 'Öteki', code: `PX-${run}` }))
      .body as Project;
    expect((await call('admin', 'PATCH', url(), { code: other.code })).status).toBe(409);
    const ok = await call('admin', 'PATCH', url(), { code: `ps-${run}-b`, timeZone: 'UTC' });
    expect(ok.body).toMatchObject({ code: `PS-${run.toUpperCase()}-B`, timeZone: 'UTC' });
  });

  it('görsel: tür baytlardan, adres yalnızca üyeye; değiştirilince eskisi silinir', async () => {
    const img = `${url()}/image`;
    expect((await call('ali', 'PUT', img, { data: PNG.toString('base64') })).status).toBe(403);
    expect(
      (await call('admin', 'PUT', img, { data: Buffer.from('<svg/>').toString('base64') })).status,
    ).toBe(400);
    const first = await call('admin', 'PUT', img, { data: PNG.toString('base64') });
    expect(first.status).toBe(200);
    expect(first.body.imageUpdatedAt).not.toBe(null);
    const key1 = (await db.project.findUniqueOrThrow({ where: { id: project.id } })).imageKey ?? '';
    expect(key1).toMatch(/\.png$/);
    const view = await call('ali', 'GET', `${url()}/image-url`);
    expect(view.status).toBe(200);
    const fetched = await fetch(view.body.url);
    expect(fetched.headers.get('content-type')).toBe('image/png');
    expect((await call('veli', 'GET', `${url()}/image-url`)).status).toBe(404);

    await call('admin', 'PUT', img, { data: PNG.toString('base64') });
    expect(await infra.deps.storage.size(key1)).toBe(null);
    expect((await call('admin', 'DELETE', img)).status).toBe(204);
    expect((await call('admin', 'GET', `${url()}/image-url`)).status).toBe(404);
    expect((await call('admin', 'DELETE', img)).status).toBe(404);
  });

  it('işlem kaydı gün sınırı projenin saat diliminde', async () => {
    await call('admin', 'PATCH', url(), { timeZone: 'Europe/Istanbul' });
    // İstanbul'da 6 Aralık 01:30 = UTC 5 Aralık 22:30
    await db.auditLog.create({
      data: {
        projectId: project.id,
        actorId: id('ali'),
        action: 'folder.create',
        entityType: 'folder',
        entityId: randomUUID(),
        data: { name: 'Gece' },
        createdAt: new Date('2025-12-05T22:30:00Z'),
      },
    });
    const day = async (d: string) =>
      (
        (await call('admin', 'GET', `${url()}/activity?from=${d}&to=${d}&actors=${id('ali')}`))
          .body as ActivityLog
      ).items.map((i) => i.target);
    expect(await day('2025-12-06')).toEqual(['Gece']);
    expect(await day('2025-12-05')).toEqual([]);
    await call('admin', 'PATCH', url(), { timeZone: 'UTC' });
    expect(await day('2025-12-05')).toEqual(['Gece']);
  });
});

describe('bildirim e-posta ayarları', () => {
  it('kişi: konu başına mod, özet saati; eski Issues tercihi geriye dönük okunur', async () => {
    expect((await call('veli', 'GET', '/me/notification-settings')).body).toEqual({
      issues: 'immediate',
      rfis: 'immediate',
      files: 'immediate',
      digestHour: 8,
    });
    await db.notificationPreference.create({
      data: { userId: id('veli'), tool: 'issues', email: false },
    });
    expect((await call('veli', 'GET', '/me/notification-settings')).body.issues).toBe('off');
    const res = await call('veli', 'PUT', '/me/notification-settings', {
      files: 'daily',
      digestHour: 18,
    });
    expect(res.body).toEqual({ issues: 'off', rfis: 'immediate', files: 'daily', digestHour: 18 });
    // Eski Issues tercihi RFI'yı etkilemez
    expect((await emailModes(db, project.id, [id('veli')], 'rfis')).get(id('veli'))).toBe(
      'immediate',
    );
    expect(
      (await call('veli', 'PUT', '/me/notification-settings', { digestHour: 24 })).status,
    ).toBe(400);
    expect((await call('veli', 'PUT', '/me/notification-settings', {})).status).toBe(400);
  });

  it('alıcı modları: ayar, eski tercih, proje geneli kapalı', async () => {
    await db.notificationSettings.upsert({
      where: { userId: id('ali') },
      create: { userId: id('ali'), issues: 'daily', files: 'off' },
      update: { issues: 'daily', files: 'off' },
    });
    // admin: yalnızca eski (2.2) tercih, ayar satırı yok
    await db.notificationPreference.create({
      data: { userId: id('admin'), tool: 'issues', email: false },
    });
    const users = [id('ali'), id('veli'), id('admin')];
    const issues = await emailModes(db, project.id, users, 'issues');
    expect([...issues.values()]).toEqual(['daily', 'off', 'off']);
    // Eski tercih yalnızca Issues'u etkiler
    const files = await emailModes(db, project.id, users, 'files');
    expect([...files.values()]).toEqual(['off', 'daily', 'immediate']);

    expect(
      (await call('admin', 'PATCH', url(), { emailNotifications: false })).body.emailNotifications,
    ).toBe(false);
    const off = await emailModes(db, project.id, users, 'issues');
    expect([...off.values()]).toEqual(['off', 'off', 'off']);
  });
});
