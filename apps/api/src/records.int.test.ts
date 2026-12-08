// Araç yetkileri, ortak kayıt altyapısı ve bildirimler (ADR 0013, dilim 2.2) – gerçek PostgreSQL ve Redis.
import { randomUUID } from 'node:crypto';
import { emailJobId, QUEUES, type Project } from '@cde/shared';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createInfraDeps } from './infra/deps.js';
import { createRecord, notifyRecord, queueEmails, withRecordRetry } from './records/service.js';
import { AUDIENCE, createTestKeys, ISSUER } from './test/helpers.js';

const config = loadConfig();
const infra = createInfraDeps(config);
const db = infra.prisma;
const run = randomUUID().slice(0, 8);
const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
const emailQueue = new Queue(QUEUES.email, { connection: redis });
let keys: Awaited<ReturnType<typeof createTestKeys>>;
let app: ReturnType<typeof buildApp>;

type Who = 'admin' | 'ali' | 'veli' | 'can' | 'outsider';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';

async function call(
  who: Who,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  payload?: object,
) {
  const token = await keys.sign({
    sub: `rc-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: `${who}-${run}@rc.test`,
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
let companyA: string;
let companyB: string;
let roleR: string;
const perms = (_who: Who) => `/projects/${project.id}/tools/issues/permissions`;
const setPerm = (who: Who, principalType: string, principalId: string, level: string) =>
  call(who, 'PUT', perms(who), { principalType, principalId, level });

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'ali', 'veli', 'can', 'outsider'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Kayıtlar', code: `RC-${run}` }))
    .body;
  companyA = (await call('admin', 'POST', '/companies', { name: `RC A ${run}` })).body.id;
  companyB = (await call('admin', 'POST', '/companies', { name: `RC B ${run}` })).body.id;
  roleR = (await call('admin', 'POST', '/roles', { name: `RC Rol ${run}` })).body.id;
  const add = (who: Who, companyId: string, roleIds: string[] = []) =>
    call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `${who}-${run}@rc.test`,
      companyId,
      roleIds,
    });
  await add('ali', companyA, [roleR]);
  await add('veli', companyA);
  await add('can', companyB);
});

afterAll(async () => {
  const ids = Object.values(userId);
  const notes = await db.notification.findMany({
    where: { userId: { in: ids } },
    select: { id: true },
  });
  for (const n of notes)
    await emailQueue.remove(emailJobId({ notificationId: n.id })).catch(() => undefined);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.company.deleteMany({ where: { name: { endsWith: run } } });
  await db.role.deleteMany({ where: { name: { endsWith: run } } });
  await emailQueue.close();
  await redis.quit();
  await app.close();
  await infra.close();
});

describe('araç yetkileri', () => {
  it('varsayılan yetki yok; yönetici her araçta yönetici', async () => {
    expect((await call('ali', 'GET', `/projects/${project.id}/tools/me`)).body).toEqual({
      issues: 'none',
      rfis: 'none',
    });
    expect((await call('admin', 'GET', `/projects/${project.id}/tools/me`)).body).toEqual({
      issues: 'admin',
      rfis: 'admin',
    });
    expect((await call('outsider', 'GET', `/projects/${project.id}/tools/me`)).status).toBe(404);
  });

  it('yalnızca proje yöneticisi yönetir; geçersiz seviye ve hedef 400', async () => {
    expect((await call('ali', 'GET', perms('ali'))).status).toBe(403);
    expect((await setPerm('ali', 'all', 'all', 'full')).status).toBe(403);
    for (const level of ['admin', 'none', 'süper'])
      expect((await setPerm('admin', 'all', 'all', level)).body.error, level).toBe('invalid_level');
    expect((await setPerm('admin', 'member', id('outsider'), 'full')).body.error).toBe(
      'invalid_principal',
    );
    expect(
      (
        await call('admin', 'PUT', `/projects/${project.id}/tools/rfis/permissions`, {
          principalType: 'all',
          principalId: 'all',
          level: 'full',
        })
      ).status,
    ).toBe(400);
  });

  it('kişi, rol ve şirket girdilerinin en yükseği uygulanır', async () => {
    await setPerm('admin', 'company', companyA, 'company');
    const res = await setPerm('admin', 'role', roleR, 'full');
    expect(
      res.body.rows.map(
        (r: { principalType: string; level: string }) => `${r.principalType}:${r.level}`,
      ),
    ).toEqual(['company:company', 'role:full']);
    expect((await call('ali', 'GET', `/projects/${project.id}/tools/me`)).body.issues).toBe('full');
    expect((await call('veli', 'GET', `/projects/${project.id}/tools/me`)).body.issues).toBe(
      'company',
    );
    expect((await call('can', 'GET', `/projects/${project.id}/tools/me`)).body.issues).toBe('none');
  });

  it('girdi silinir; olmayan girdi 404; çıkarılan üyenin kişisel girdisi silinir', async () => {
    await setPerm('admin', 'member', id('can'), 'manage');
    const del = await call('admin', 'DELETE', `${perms('admin')}/member/${id('can')}`);
    expect(del.body.rows).toHaveLength(2);
    expect((await call('admin', 'DELETE', `${perms('admin')}/member/${id('can')}`)).status).toBe(
      404,
    );

    await setPerm('admin', 'member', id('can'), 'manage');
    await call('admin', 'DELETE', `/projects/${project.id}/members/${id('can')}`);
    expect(
      await db.toolPermission.count({ where: { principalType: 'member', principalId: id('can') } }),
    ).toBe(0);
    await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `can-${run}@rc.test`,
      companyId: companyB,
    });
  });
});

describe('kayıt numarası', () => {
  it('proje + araç başına artar; eşzamanlı oluşturmada çakışma tekrar denenir', async () => {
    const make = () =>
      withRecordRetry(() =>
        db.$transaction((tx) =>
          createRecord(tx, {
            projectId: project.id,
            tool: 'issues',
            title: 'Eşzamanlı',
            status: 'open',
            createdById: id('veli'),
            published: true,
            participants: [],
          }),
        ),
      );
    const records = await Promise.all([make(), make(), make(), make(), make()]);
    expect(records.map((r) => r.number).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(
      await db.recordActivity.count({
        where: { recordId: { in: records.map((r) => r.id) }, kind: 'created' },
      }),
    ).toBe(5);
  });
});

describe('bildirimler', () => {
  const newRecord = (
    published: boolean,
    participants: Parameters<typeof createRecord>[1]['participants'],
  ) =>
    db.$transaction((tx) =>
      createRecord(tx, {
        projectId: project.id,
        tool: 'issues',
        title: `Sızıntı ${published ? 'yayımlı' : 'taslak'}`,
        status: 'open',
        createdById: id('veli'),
        published,
        participants,
      }),
    );

  it('alıcılar: oluşturan + atanan (şirket açılır) + izleyici; işlemi yapan ve ilgisiz olanlar hariç', async () => {
    await call('can', 'PUT', '/me/notification-settings', { issues: 'off' });
    const r = await newRecord(true, [
      { kind: 'assignee', principalType: 'company', principalId: companyA },
      { kind: 'watcher', principalType: 'member', principalId: id('can') },
    ]);
    const emailIds = await db.$transaction((tx) =>
      notifyRecord(tx, { recordId: r.id, kind: 'record.assigned', actorId: id('veli') }),
    );
    const notes = await db.notification.findMany({ where: { recordId: r.id } });
    const byUser = new Map(notes.map((n) => [n.userId, n]));
    // veli işlemi yaptı; admin ilgisiz; ali şirket ataması, can izleyici (erişimi olmasa da)
    expect([...byUser.keys()].sort()).toEqual([id('ali'), id('can')].sort());
    expect(byUser.get(id('can'))?.emailPending).toBe(false);
    expect(emailIds).toEqual([byUser.get(id('ali'))?.id]);
    expect(byUser.get(id('ali'))?.data).toMatchObject({
      title: 'Sızıntı yayımlı',
      actorName: `veli ${run}`,
      projectName: 'Kayıtlar',
    });

    // Oluşturan, başkası işlem yapınca bildirim alır
    await db.$transaction((tx) =>
      notifyRecord(tx, { recordId: r.id, kind: 'record.updated', actorId: id('ali') }),
    );
    expect(await db.notification.count({ where: { recordId: r.id, userId: id('veli') } })).toBe(1);
  });

  it('taslak ve silinmiş kayıtta bildirim yok', async () => {
    const draft = await newRecord(false, [
      { kind: 'assignee', principalType: 'member', principalId: id('ali') },
    ]);
    expect(
      await db.$transaction((tx) =>
        notifyRecord(tx, { recordId: draft.id, kind: 'record.assigned', actorId: id('veli') }),
      ),
    ).toEqual([]);
    const gone = await newRecord(true, [
      { kind: 'assignee', principalType: 'member', principalId: id('ali') },
    ]);
    await db.record.update({ where: { id: gone.id }, data: { deletedAt: new Date() } });
    await db.$transaction((tx) =>
      notifyRecord(tx, { recordId: gone.id, kind: 'record.updated', actorId: id('veli') }),
    );
    expect(await db.notification.count({ where: { recordId: { in: [draft.id, gone.id] } } })).toBe(
      0,
    );
  });

  it('rol izleyicisi o rolün üyelerine açılır (rolü olmayan şirket arkadaşına gitmez)', async () => {
    const r = await newRecord(true, [
      { kind: 'watcher', principalType: 'role', principalId: roleR },
    ]);
    await db.$transaction((tx) =>
      notifyRecord(tx, { recordId: r.id, kind: 'record.updated', actorId: id('veli') }),
    );
    expect(
      (await db.notification.findMany({ where: { recordId: r.id } })).map((n) => n.userId),
    ).toEqual([id('ali')]);
  });

  it('e-posta işi kuyruğa eklenir (aynı bildirim için tek iş)', async () => {
    const n = await db.notification.findFirstOrThrow({
      where: { userId: id('ali'), emailPending: true },
    });
    const log = { error: () => undefined } as unknown as Parameters<typeof queueEmails>[1];
    await queueEmails(infra.deps.jobs, log, [n.id, n.id]);
    expect(await emailQueue.getJob(emailJobId({ notificationId: n.id }))).toBeDefined();
  });

  it('zil: kişi yalnızca kendi bildirimlerini görür ve okur; okunmamış sayısı', async () => {
    const list = await call('ali', 'GET', '/notifications');
    expect(list.status).toBe(200);
    expect(list.body.unread).toBeGreaterThanOrEqual(2);
    const first = list.body.items[0];
    expect((await call('veli', 'POST', `/notifications/${first.id}/read`)).status).toBe(404);
    expect((await call('ali', 'POST', `/notifications/${first.id}/read`)).status).toBe(204);
    expect((await call('ali', 'GET', '/notifications')).body.unread).toBe(list.body.unread - 1);
    expect((await call('ali', 'POST', '/notifications/read-all')).status).toBe(204);
    expect((await call('ali', 'GET', '/notifications')).body.unread).toBe(0);
  });

  it('projeden çıkarılınca o projenin bildirimleri görünmez; e-posta tercihi okunur', async () => {
    expect((await call('can', 'GET', '/me/notification-settings')).body).toEqual({
      issues: 'off',
      rfis: 'immediate',
      files: 'immediate',
      digestHour: 8,
    });
    expect((await call('can', 'GET', '/notifications')).body.items.length).toBeGreaterThan(0);
    await call('admin', 'DELETE', `/projects/${project.id}/members/${id('can')}`);
    expect((await call('can', 'GET', '/notifications')).body).toEqual({ items: [], unread: 0 });
  });
});
