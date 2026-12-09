// Konumlar (dilim 2.11c, ADR 0028): ağaç, taşıma, içe aktarma, Issue bağlantısı ve süzgeç.
import { randomUUID } from 'node:crypto';
import type { Issue, IssueConfig, LocationList, Project } from '@cde/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createInfraDeps } from './infra/deps.js';
import { AUDIENCE, createTestKeys, ISSUER } from './test/helpers.js';

const infra = createInfraDeps(loadConfig());
const db = infra.prisma;
const run = randomUUID().slice(0, 8);
let keys: Awaited<ReturnType<typeof createTestKeys>>;
let app: ReturnType<typeof buildApp>;

type Who = 'admin' | 'ali' | 'veli';
const userId: Partial<Record<Who, string>> = {};
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function call(who: Who, method: Method, url: string, payload?: object) {
  const token = await keys.sign({
    sub: `loc-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: `${who}-${run}@loc.test`,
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
let other: Project;
let typeId = '';
const base = () => `/projects/${project.id}/locations`;
const list = async (who: Who = 'admin') => (await call(who, 'GET', base())).body as LocationList;
const add = (name: string, parentId: string | null = null, p = project) =>
  call('admin', 'POST', `/projects/${p.id}/locations`, { name, parentId });

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'ali', 'veli'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Konum', code: `LC-${run}` })).body;
  other = (await call('admin', 'POST', '/projects', { name: 'Diğer', code: `LD-${run}` })).body;
  await call('admin', 'POST', `/projects/${project.id}/members`, { email: `ali-${run}@loc.test` });
  const c = (await call('admin', 'GET', `/projects/${project.id}/issue-config`))
    .body as IssueConfig;
  typeId = c.categories[0]?.types[0]?.id ?? '';
});

afterAll(async () => {
  const ids = Object.values(userId);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await infra.close();
});

describe('konumlar', () => {
  let blokA = '';
  let kat1 = '';
  let kat2 = '';

  it('yönetici ağaç kurar; üye okur ama düzenleyemez, üye olmayana 404', async () => {
    blokA = (await add('A Blok')).body.id;
    const blokB = (await add('B Blok')).body.id;
    kat2 = (await add('2. Kat', blokA)).body.id;
    kat1 = (await add('1. Kat', blokA)).body.id;
    expect((await add('a blok')).status).toBe(409); // kardeşte aynı ad (büyük/küçük harf yok sayılır)
    expect((await add('1. Kat', blokB)).status).toBe(201); // başka üst altında olur
    expect((await add('X', other.id === project.id ? null : kat1, other)).body.error).toBe(
      'invalid_parent',
    );
    expect((await add('Bozuk > Ad')).status).toBe(400);

    const l = await list('ali');
    expect(l.canManage).toBe(false);
    expect(l.items.map((x) => x.name)).toEqual(['A Blok', '2. Kat', '1. Kat', 'B Blok', '1. Kat']);
    expect((await list()).canManage).toBe(true);
    expect((await call('ali', 'POST', base(), { name: 'Y', parentId: null })).status).toBe(403);
    expect((await call('ali', 'PATCH', `/locations/${kat1}`, { name: 'Y' })).status).toBe(403);
    expect((await call('veli', 'GET', base())).status).toBe(404);
    expect((await call('veli', 'DELETE', `/locations/${kat1}`)).status).toBe(404);
  });

  it('yeniden adlandırır, sıralar ve taşır; kendi altına taşınamaz', async () => {
    const r = await call('admin', 'PATCH', `/locations/${kat1}`, { position: 0 });
    expect(r.status).toBe(200);
    expect((await list()).items.slice(0, 3).map((x) => x.name)).toEqual([
      'A Blok',
      '1. Kat',
      '2. Kat',
    ]);
    expect(
      (await call('admin', 'PATCH', `/locations/${kat2}`, { name: 'İkinci Kat' })).status,
    ).toBe(200);
    expect(
      (await call('admin', 'PATCH', `/locations/${blokA}`, { parentId: kat1 })).body.error,
    ).toBe('invalid_parent');
    expect(
      (await call('admin', 'PATCH', `/locations/${blokA}`, { parentId: blokA })).body.error,
    ).toBe('invalid_parent');
    // Kök düzeye taşı, sonra geri
    const moved = await call('admin', 'PATCH', `/locations/${kat2}`, { parentId: null });
    expect(moved.body).toMatchObject({ parentId: null, name: 'İkinci Kat' });
    await call('admin', 'PATCH', `/locations/${kat2}`, { parentId: blokA });
    const items = (await list()).items;
    expect(items.filter((x) => x.parentId === blokA).map((x) => [x.name, x.position])).toEqual([
      ['1. Kat', 0],
      ['İkinci Kat', 1],
    ]);
    expect(items.filter((x) => x.parentId === null).map((x) => x.position)).toEqual([0, 1]);

    // Kök düzeyde B Blok başa: kardeşler yeniden numaralanır
    const blokB = items.find((x) => x.name === 'B Blok')?.id ?? '';
    await call('admin', 'PATCH', `/locations/${blokB}`, { position: 0 });
    expect(
      (await list()).items.filter((x) => x.parentId === null).map((x) => [x.name, x.position]),
    ).toEqual([
      ['B Blok', 0],
      ['A Blok', 1],
    ]);
    await call('admin', 'PATCH', `/locations/${blokB}`, { position: 1 });

    // Taşımada alt ağacın yüksekliği de sayılır (en çok 10 düzey)
    await call('admin', 'POST', `${base()}/import`, {
      text: 'D1 > D2 > D3 > D4 > D5 > D6 > D7 > D8 > D9\nM1 > M2',
    });
    const deep = (await list()).items;
    const id = (n: string) => deep.find((x) => x.name === n)?.id ?? '';
    expect(
      (await call('admin', 'PATCH', `/locations/${id('M1')}`, { parentId: id('D9') })).body.error,
    ).toBe('too_deep');
    expect(
      (await call('admin', 'PATCH', `/locations/${id('M2')}`, { parentId: id('D9') })).status,
    ).toBe(200);
    expect((await add('D11', id('M2'))).body.error).toBe('too_deep');
    for (const n of ['D1', 'M1']) await call('admin', 'DELETE', `/locations/${id(n)}`);
  });

  it('içe aktarma var olanla birleşir (girinti ve yol)', async () => {
    const text = 'A Blok\n\t1. Kat\n\t\tDaire 1\n\t\tDaire 2\nC Blok > Bodrum\n  bozuk\n';
    const bad = await call('admin', 'POST', `${base()}/import`, { text: 'A\n\t\tB' });
    expect(bad.body.error).toBe('invalid_import');
    const r = await call('admin', 'POST', `${base()}/import`, {
      text: text.replace('  bozuk\n', ''),
    });
    expect(r.body).toEqual({ created: 4, existing: 2 });
    const again = await call('admin', 'POST', `${base()}/import`, { text: 'a blok > 1. kat' });
    expect(again.body).toEqual({ created: 0, existing: 2 });
    const names = (await list()).items.map((x) => x.name);
    expect(names).toContain('Daire 2');
    expect(names).toContain('Bodrum');
  });

  it('Issue konuma bağlanır, yol döner, alt konumla süzülür; kullanılan konum silinmez', async () => {
    const items = (await list()).items;
    const daire = items.find((x) => x.name === 'Daire 1')?.id ?? '';
    const foreign = (await add('Yabancı', null, other)).body.id;
    const create = (body: object) =>
      call('admin', 'POST', `/projects/${project.id}/issues`, { title: 'K', typeId, ...body });
    expect((await create({ locationId: foreign })).body.error).toBe('invalid_location');
    const issue = (await create({ locationId: daire })).body as Issue;
    expect(issue.location).toEqual({
      id: daire,
      path: ['A Blok', '1. Kat', 'Daire 1'],
      ids: [blokA, kat1, daire],
    });
    const plain = (await create({})).body as Issue;
    expect(plain.location).toBeNull();

    const q = (ids: string) =>
      call('admin', 'GET', `/projects/${project.id}/issues?locationIds=${ids}`);
    const ids = (r: { body: { items: Issue[] } }) => r.body.items.map((i) => i.id);
    expect(ids(await q(blokA))).toEqual([issue.id]);
    expect(ids(await q(kat2))).toEqual([]);

    // Değişiklik kaydı yol metniyle
    const upd = await call('admin', 'PATCH', `/issues/${plain.id}`, { locationId: kat2 });
    expect(upd.status).toBe(200);
    const hist = await db.recordActivity.findMany({ where: { recordId: plain.id } });
    expect(JSON.stringify(hist.map((h) => h.data))).toContain('A Blok > İkinci Kat');

    // Ad değişince Issue yeni yolu gösterir
    await call('admin', 'PATCH', `/locations/${blokA}`, { name: 'A1 Blok' });
    const got = (await call('admin', 'GET', `/issues/${issue.id}`)).body.issue as Issue;
    expect(got.location?.path[0]).toBe('A1 Blok');

    expect((await call('admin', 'DELETE', `/locations/${blokA}`)).status).toBe(409);
    expect((await call('admin', 'DELETE', `/locations/${daire}`)).status).toBe(409);
    await call('admin', 'PATCH', `/issues/${plain.id}`, { locationId: null });
    expect((await call('admin', 'DELETE', `/locations/${kat2}`)).status).toBe(204);
    const c = items.find((x) => x.name === 'C Blok')?.id ?? '';
    expect((await call('admin', 'DELETE', `/locations/${c}`)).status).toBe(204);
    const left = (await list()).items.map((x) => x.name);
    expect(left).not.toContain('Bodrum');
    expect(left).not.toContain('İkinci Kat');
  });

  it('konum zorunlu alan olabilir; işlem kaydına yazılır', async () => {
    await call('admin', 'PATCH', `/issue-types/${typeId}`, {
      fields: { required: ['location'], hidden: [], custom: [] },
    });
    const r = await call('admin', 'POST', `/projects/${project.id}/issues`, { title: 'Z', typeId });
    expect(r.body.error).toBe('required_fields');
    expect(r.body.message).toContain('Location');
    await call('admin', 'PATCH', `/issue-types/${typeId}`, {
      fields: { required: [], hidden: [], custom: [] },
    });
    const log = await call('admin', 'GET', `/projects/${project.id}/activity?categories=settings`);
    const labels = (log.body.items as { label: string }[]).map((i) => i.label);
    expect(labels).toContain('Location added');
    expect(labels).toContain('Locations imported');
    expect(labels).toContain('Location deleted');
  });
});
