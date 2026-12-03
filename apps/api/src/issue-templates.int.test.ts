// Issue şablonları, silme/geri yükleme ve tipe göre görünürlük (dilim 2.6b) – gerçek PostgreSQL ile.
import { randomUUID } from 'node:crypto';
import type { Issue, IssueConfig, Project, ToolPermissions } from '@cde/shared';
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

type Who = 'admin' | 'can' | 'ece' | 'mert';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function call(who: Who, method: Method, url: string, payload?: object) {
  const token = await keys.sign({
    sub: `it-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: `${who}-${run}@it.test`,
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
let typeA = '';
let typeB = '';
const perms = () => `/projects/${project.id}/tools/issues/permissions`;
const config = async (who: Who) =>
  (await call(who, 'GET', `/projects/${project.id}/issue-config`)).body as IssueConfig;
const create = (who: Who, body: Record<string, unknown>) =>
  call(who, 'POST', `/projects/${project.id}/issues`, body);
const listIds = async (who: Who, query = '') =>
  ((await call(who, 'GET', `/projects/${project.id}/issues${query}`)).body.items as Issue[]).map(
    (i) => i.title,
  );
const member = (who: Who) => ({ principalType: 'member', principalId: id(who) });

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'can', 'ece', 'mert'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Şablon', code: `IT-${run}` })).body;
  for (const who of ['can', 'ece', 'mert'] as const)
    await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `${who}-${run}@it.test`,
      companyId: null,
    });
  await call('admin', 'PUT', perms(), { ...member('can'), level: 'full' });
  await call('admin', 'PUT', perms(), { ...member('ece'), level: 'full' });
  await call('admin', 'PUT', perms(), { ...member('mert'), level: 'manage' });
  const c = await config('admin');
  typeA = c.categories[0]?.types[0]?.id ?? '';
  typeB = c.categories[1]?.types[0]?.id ?? '';
});

afterAll(async () => {
  const ids = Object.values(userId);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await infra.close();
});

describe('tipe göre görünürlük', () => {
  let hiddenId = '';

  beforeAll(async () => {
    hiddenId = (await create('mert', { title: 'Gizli B', typeId: typeB })).body.id;
    await create('mert', { title: 'Açık A', typeId: typeA });
  });

  it('yalnızca seçilen tipler görünür; ayar panelde döner, seviye değişince korunur', async () => {
    const set = await call('admin', 'PUT', perms(), {
      ...member('can'),
      level: 'full',
      issueTypes: [typeA],
    });
    expect(set.status).toBe(200);
    const row = (set.body as ToolPermissions).rows.find((r) => r.principalId === id('can'));
    expect(row?.issueTypes).toEqual([typeA]);
    expect(await listIds('can')).toEqual(['Açık A']);
    expect((await call('can', 'GET', `/issues/${hiddenId}`)).status).toBe(404);
    expect((await config('can')).visibleTypeIds).toEqual([typeA]);
    expect((await config('admin')).visibleTypeIds).toBeNull();

    // Seviye değişikliği (tipler verilmeden) görünürlüğü korur
    await call('admin', 'PUT', perms(), { ...member('can'), level: 'companyAssign' });
    await call('admin', 'PUT', perms(), { ...member('can'), level: 'full' });
    expect((await config('can')).visibleTypeIds).toEqual([typeA]);
  });

  it('görünmeyen tiple Issue açılamaz, tip ona çevrilemez', async () => {
    expect((await create('can', { title: 'X', typeId: typeB })).body.error).toBe('invalid_type');
    const own = (await create('can', { title: 'Kendi', typeId: typeA })).body as Issue;
    expect((await call('can', 'PATCH', `/issues/${own.id}`, { typeId: typeB })).body.error).toBe(
      'invalid_type',
    );
  });

  it('izleyici ya da atanan tipi görmese de Issue’yu görür', async () => {
    await call('mert', 'PATCH', `/issues/${hiddenId}`, { watchers: [member('can')] });
    expect((await call('can', 'GET', `/issues/${hiddenId}`)).status).toBe(200);
    expect(await listIds('can')).toContain('Gizli B');
  });

  it('başka projenin tipi verilemez; null tüm tiplere döner', async () => {
    const bad = await call('admin', 'PUT', perms(), {
      ...member('can'),
      level: 'full',
      issueTypes: [randomUUID()],
    });
    expect(bad.body.error).toBe('invalid_type');
    await call('admin', 'PUT', perms(), { ...member('can'), level: 'full', issueTypes: null });
    expect((await config('can')).visibleTypeIds).toBeNull();
  });

  it('boş liste: hiçbir tip görünmez, yalnızca katıldığı Issue’lar', async () => {
    await call('admin', 'PUT', perms(), { ...member('ece'), level: 'full', issueTypes: [] });
    expect((await config('ece')).visibleTypeIds).toEqual([]);
    expect(await listIds('ece')).toEqual([]);
    await call('admin', 'PUT', perms(), { ...member('ece'), level: 'full', issueTypes: null });
  });
});

describe('silme ve geri yükleme', () => {
  let issueId = '';

  beforeAll(async () => {
    issueId = (await create('can', { title: 'Silinecek', typeId: typeA })).body.id;
  });

  it('başkası (tüm görünürlük) silemez; oluşturan nedenle siler', async () => {
    expect((await call('ece', 'POST', `/issues/${issueId}/delete`, {})).status).toBe(403);
    const del = await call('can', 'POST', `/issues/${issueId}/delete`, { reason: 'Mükerrer' });
    expect(del.status).toBe(204);
    expect((await call('can', 'POST', `/issues/${issueId}/delete`, {})).status).toBe(409);
    const audit = await db.auditLog.findFirst({
      where: { entityId: issueId, action: 'issue.delete' },
    });
    expect(audit?.data).toMatchObject({ reason: 'Mükerrer' });
  });

  it('silineni oluşturan ve yönetenler görür, diğerleri 404; varsayılan listede yok', async () => {
    expect(await listIds('can')).not.toContain('Silinecek');
    expect(await listIds('can', '?deleted=true')).toEqual(['Silinecek']);
    expect(await listIds('mert', '?deleted=true')).toEqual(['Silinecek']);
    expect(await listIds('ece', '?deleted=true')).toEqual([]);
    expect((await call('ece', 'GET', `/issues/${issueId}`)).status).toBe(404);
    const d = await call('can', 'GET', `/issues/${issueId}`);
    expect(d.body.issue.deletedAt).not.toBeNull();
    expect(d.body.issue.can).toMatchObject({ edit: false, delete: false, restore: false });
    expect(d.body.activity.at(-1)).toMatchObject({ kind: 'deleted', data: { reason: 'Mükerrer' } });
  });

  it('silinen düzenlenemez, yorumlanamaz', async () => {
    expect((await call('mert', 'PATCH', `/issues/${issueId}`, { status: 'closed' })).status).toBe(
      409,
    );
    expect(
      (await call('mert', 'POST', `/issues/${issueId}/comments`, { body: 'Not' })).status,
    ).toBe(403);
  });

  it('yalnızca yönetenler geri yükler', async () => {
    expect((await call('can', 'POST', `/issues/${issueId}/restore`)).status).toBe(403);
    const ok = await call('mert', 'POST', `/issues/${issueId}/restore`);
    expect(ok.status).toBe(200);
    expect(ok.body.deletedAt).toBeNull();
    expect(await listIds('ece')).toContain('Silinecek');
    expect((await call('mert', 'POST', `/issues/${issueId}/restore`)).status).toBe(409);
    expect(await db.auditLog.count({ where: { entityId: issueId, action: 'issue.restore' } })).toBe(
      1,
    );
  });
});

describe('şablonlar', () => {
  let rootCauseId = '';

  beforeAll(async () => {
    rootCauseId = (await config('admin')).rootCauses[0]?.causes[0]?.id ?? '';
  });

  it('yönetici oluşturur; içerik doğrulanır; yönetmeyen 403', async () => {
    const url = `/projects/${project.id}/issue-templates`;
    const body = {
      name: 'Islak hacim kontrolü',
      title: 'Su yalıtımı',
      typeId: typeA,
      priority: 'high',
      assignee: member('ece'),
      rootCauseId,
    };
    expect((await call('mert', 'POST', url, body)).status).toBe(403);
    const ok = await call('admin', 'POST', url, body);
    expect(ok.status).toBe(201);
    const t = (ok.body as IssueConfig).templates.find((x) => x.name === 'Islak hacim kontrolü');
    expect(t).toMatchObject({
      title: 'Su yalıtımı',
      priority: 'high',
      assignee: member('ece'),
      rootCauseId,
      watchers: [],
      active: true,
    });
    expect(
      (await call('admin', 'POST', url, { ...body, name: 'ıslak HACİM kontrolü' })).status,
    ).toBe(409);
    expect(
      (
        await call('admin', 'POST', url, {
          name: 'Y',
          typeId: typeA,
          custom: { [randomUUID()]: 'x' },
        })
      ).body.error,
    ).toBe('invalid_field');
    expect(
      (await call('admin', 'POST', url, { name: 'Z', typeId: typeA, assignee: member('admin') }))
        .status,
    ).toBe(201);
    expect(
      (
        await call('admin', 'POST', url, {
          name: 'W',
          typeId: typeA,
          watchers: [{ principalType: 'member', principalId: randomUUID() }],
        })
      ).status,
    ).toBe(400);
  });

  it('güncelleme yalnızca verilen alanı değiştirir; pasif ve tipi görünmeyen şablon üyeye çıkmaz', async () => {
    const all = (await config('admin')).templates;
    const t = all.find((x) => x.name === 'Islak hacim kontrolü');
    const up = await call('admin', 'PATCH', `/issue-templates/${t?.id}`, { active: false });
    expect(up.status).toBe(200);
    const after = (up.body as IssueConfig).templates.find((x) => x.id === t?.id);
    expect(after).toMatchObject({ active: false, title: 'Su yalıtımı', priority: 'high' });
    expect((await config('can')).templates.map((x) => x.name)).toEqual(['Z']);

    await call('admin', 'PATCH', `/issue-templates/${t?.id}`, { active: true });
    await call('admin', 'PUT', perms(), { ...member('can'), level: 'full', issueTypes: [typeB] });
    expect((await config('can')).templates).toEqual([]);
    await call('admin', 'PUT', perms(), { ...member('can'), level: 'full', issueTypes: null });
    expect((await config('can')).templates).toHaveLength(2);
  });

  it('silinir (204)', async () => {
    const t = (await config('admin')).templates.find((x) => x.name === 'Z');
    expect((await call('mert', 'DELETE', `/issue-templates/${t?.id}`)).status).toBe(403);
    expect((await call('admin', 'DELETE', `/issue-templates/${t?.id}`)).status).toBe(204);
    expect((await config('admin')).templates.map((x) => x.name)).toEqual(['Islak hacim kontrolü']);
  });
});
