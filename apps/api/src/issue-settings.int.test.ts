// Issue ayarları ve alanlar (dilim 2.6a) – gerçek PostgreSQL ile.
import { randomUUID } from 'node:crypto';
import type { Issue, IssueConfig, Project } from '@cde/shared';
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

type Who = 'admin' | 'can' | 'mert' | 'outsider';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function call(who: Who, method: Method, url: string, payload?: object) {
  const token = await keys.sign({
    sub: `ic-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: `${who}-${run}@ic.test`,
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
const config = async (who: Who = 'admin') =>
  (await call(who, 'GET', `/projects/${project.id}/issue-config`)).body as IssueConfig;
const firstType = (c: IssueConfig) => c.categories[0]?.types[0];
const create = (who: Who, body: Record<string, unknown>) =>
  call(who, 'POST', `/projects/${project.id}/issues`, body);

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'can', 'mert', 'outsider'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Ayarlar', code: `IC-${run}` })).body;
  for (const who of ['can', 'mert'] as const)
    await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `${who}-${run}@ic.test`,
      companyId: null,
    });
  const perm = (who: Who, level: string) =>
    call('admin', 'PUT', `/projects/${project.id}/tools/issues/permissions`, {
      principalType: 'member',
      principalId: id(who),
      level,
    });
  await perm('can', 'full');
  await perm('mert', 'manage');
});

afterAll(async () => {
  const ids = Object.values(userId);
  // Kök neden kullanan Issue'lu proje silinebilmeli (FK NoAction, zincirleme silme)
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await infra.close();
});

describe('yapılandırma', () => {
  it('varsayılan kök nedenler bir kez kurulur; üye okur, üye olmayana 404', async () => {
    const [a, b] = await Promise.all([config('can'), config('admin')]);
    expect(a.rootCauses.map((c) => c.name)).toEqual([
      'Güvenlik',
      'Kalite',
      'Koordinasyon',
      'Tasarım',
    ]);
    expect(b.rootCauses).toHaveLength(4);
    expect(await db.issueRootCauseCategory.count({ where: { projectId: project.id } })).toBe(4);
    expect(a.activeStatuses).toEqual(['draft', 'open', 'pending', 'in_review', 'closed']);
    expect(firstType(a)?.fields).toEqual({ required: [], hidden: [], custom: [] });
    expect((await call('outsider', 'GET', `/projects/${project.id}/issue-config`)).status).toBe(
      404,
    );
  });

  it('ayarları yalnızca araç yöneticisi (proje yöneticisi) değiştirir; her değişiklik audit', async () => {
    const url = `/projects/${project.id}/issue-statuses`;
    const all = ['draft', 'open', 'pending', 'in_progress', 'closed'];
    expect((await call('can', 'PUT', url, { active: all })).status).toBe(403);
    expect((await call('mert', 'PUT', url, { active: all })).status).toBe(403);
    const ok = await call('admin', 'PUT', url, { active: all });
    expect(ok.status).toBe(200);
    expect(ok.body.activeStatuses).toEqual(all);
    const audit = await db.auditLog.findFirst({
      where: { projectId: project.id, action: 'issue.statuses.update' },
    });
    expect(audit?.actorId).toBe(id('admin'));
  });
});

describe('durumlar', () => {
  it('Taslak/Açık/Kapalı kapatılamaz; pasif duruma geçilemez', async () => {
    const url = `/projects/${project.id}/issue-statuses`;
    const bad = await call('admin', 'PUT', url, { active: ['draft', 'open'] });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toContain('Closed');
    await call('admin', 'PUT', url, { active: ['draft', 'open', 'closed'] });
    const typeId = firstType(await config())?.id;
    const issue = (await create('can', { title: 'Durum', typeId })).body as Issue;
    expect((await call('can', 'PATCH', `/issues/${issue.id}`, { status: 'pending' })).status).toBe(
      403,
    );
    expect((await create('can', { title: 'Pasif', typeId, status: 'pending' })).body.error).toBe(
      'inactive_status',
    );
    await call('admin', 'PUT', url, { active: ['draft', 'open', 'pending', 'closed'] });
    expect((await call('can', 'PATCH', `/issues/${issue.id}`, { status: 'pending' })).status).toBe(
      200,
    );
  });
});

describe('kök nedenler', () => {
  it('oluşturulur, yeniden adlandırılır, pasife alınır; kullanılan silinmez', async () => {
    const cat = await call('admin', 'POST', `/projects/${project.id}/issue-root-cause-categories`, {
      name: 'Çevre',
    });
    expect(cat.status).toBe(201);
    const catId = (cat.body as IssueConfig).rootCauses.find((c) => c.name === 'Çevre')?.id;
    const dup = await call('admin', 'POST', `/projects/${project.id}/issue-root-cause-categories`, {
      name: 'çevre',
    });
    expect(dup.status).toBe(409);
    const cause = await call('admin', 'POST', `/issue-root-cause-categories/${catId}/causes`, {
      name: 'Atık',
    });
    const causeId = (cause.body as IssueConfig).rootCauses
      .find((c) => c.id === catId)
      ?.causes.find((c) => c.name === 'Atık')?.id;
    expect(causeId).toBeTruthy();
    expect(
      (await call('can', 'POST', `/issue-root-cause-categories/${catId}/causes`, { name: 'X' }))
        .status,
    ).toBe(403);

    const typeId = firstType(await config())?.id;
    const issue = await create('can', { title: 'Kök', typeId, rootCauseId: causeId });
    expect(issue.status).toBe(201);
    expect((issue.body as Issue).rootCause).toEqual({
      id: causeId,
      name: 'Atık',
      category: 'Çevre',
    });

    expect((await call('admin', 'DELETE', `/issue-root-causes/${causeId}`)).status).toBe(409);
    expect((await call('admin', 'DELETE', `/issue-root-cause-categories/${catId}`)).status).toBe(
      409,
    );
    const off = await call('admin', 'PATCH', `/issue-root-causes/${causeId}`, { active: false });
    expect(off.status).toBe(200);
    // Pasif kök neden yeni Issue'da seçilemez; var olan değer korunur
    expect(
      (await create('can', { title: 'Pasif kök', typeId, rootCauseId: causeId })).body.error,
    ).toBe('inactive_root_cause');
    const detail = await call('can', 'GET', `/issues/${(issue.body as Issue).id}`);
    expect(detail.body.issue.rootCause.name).toBe('Atık');

    // Kullanılmayan silinir
    const spare = await call('admin', 'POST', `/issue-root-cause-categories/${catId}/causes`, {
      name: 'Gürültü',
    });
    const spareId = (spare.body as IssueConfig).rootCauses
      .find((c) => c.id === catId)
      ?.causes.find((c) => c.name === 'Gürültü')?.id;
    expect((await call('admin', 'DELETE', `/issue-root-causes/${spareId}`)).status).toBe(204);
    expect(await db.issueRootCause.count({ where: { id: spareId ?? '' } })).toBe(0);
  });

  it('başka projenin kök nedeni seçilemez', async () => {
    const other = (await call('admin', 'POST', '/projects', { name: 'Diğer', code: `IC2-${run}` }))
      .body as Project;
    const oc = (await call('admin', 'GET', `/projects/${other.id}/issue-config`))
      .body as IssueConfig;
    const foreign = oc.rootCauses[0]?.causes[0]?.id;
    const typeId = firstType(await config())?.id;
    const res = await create('can', { title: 'Yabancı', typeId, rootCauseId: foreign });
    expect(res.body.error).toBe('invalid_root_cause');
  });
});

describe('özel alanlar ve zorunlu alanlar', () => {
  let typeId = '';
  let blok = '';
  let kat = '';

  beforeAll(async () => {
    const add = (body: object) =>
      call('admin', 'POST', `/projects/${project.id}/issue-custom-fields`, body);
    const a = await add({ name: 'Blok', kind: 'list', options: ['A', 'B'] });
    expect(a.status).toBe(201);
    const b = await add({ name: 'Kat', kind: 'number' });
    const fields = (b.body as IssueConfig).customFields;
    blok = fields.find((f) => f.name === 'Blok')?.id ?? '';
    kat = fields.find((f) => f.name === 'Kat')?.id ?? '';
    typeId = firstType(await config())?.id ?? '';
  });

  it('alan oluşturma yöneticiye özel; liste seçeneksiz olamaz', async () => {
    const url = `/projects/${project.id}/issue-custom-fields`;
    expect((await call('can', 'POST', url, { name: 'X', kind: 'text' })).status).toBe(403);
    expect((await call('admin', 'POST', url, { name: 'X', kind: 'list' })).status).toBe(400);
    expect((await call('admin', 'POST', url, { name: 'blok', kind: 'text' })).status).toBe(409);
  });

  it('tipte olmayan alana değer girilemez; tipe eklenince türüne göre doğrulanır', async () => {
    expect(
      (await create('can', { title: 'Alan', typeId, custom: { [blok]: 'A' } })).body.error,
    ).toBe('invalid_field');
    const patch = await call('admin', 'PATCH', `/issue-types/${typeId}`, {
      fields: { required: [], hidden: [], custom: [blok, kat] },
    });
    expect(patch.status).toBe(200);
    expect(
      (await create('can', { title: 'Alan', typeId, custom: { [blok]: 'C' } })).body.error,
    ).toBe('invalid_field');
    const ok = await create('can', { title: 'Alan', typeId, custom: { [blok]: 'A', [kat]: 3 } });
    expect(ok.status).toBe(201);
    expect((ok.body as Issue).custom).toEqual({ [blok]: 'A', [kat]: 3 });

    // Güncelleme birleştirir; null siler; etkinlik alan adını yazar
    const issueId = (ok.body as Issue).id;
    const up = await call('can', 'PATCH', `/issues/${issueId}`, { custom: { [kat]: null } });
    expect(up.body.custom).toEqual({ [blok]: 'A' });
    const detail = await call('can', 'GET', `/issues/${issueId}`);
    const act = detail.body.activity.find((a: { kind: string }) => a.kind === 'field');
    expect(act.data).toMatchObject({ field: 'custom', label: 'Kat', from: 3, to: null });

    // Başka projenin alanı tipe eklenemez; kullanılan alan silinmez
    expect(
      (
        await call('admin', 'PATCH', `/issue-types/${typeId}`, {
          fields: { custom: [randomUUID()] },
        })
      ).body.error,
    ).toBe('invalid_field');
    expect((await call('admin', 'DELETE', `/issue-custom-fields/${blok}`)).status).toBe(409);
  });

  it('zorunlu alan eksikse yayımlanmaz, taslak kaydedilir; değişiklik zorunlu alanı boşaltamaz', async () => {
    await call('admin', 'PATCH', `/issue-types/${typeId}`, {
      fields: { required: ['dueDate', blok], hidden: ['priority'], custom: [blok, kat] },
    });
    const missing = await create('can', { title: 'Eksik', typeId });
    expect(missing.status).toBe(400);
    expect(missing.body.error).toBe('required_fields');
    expect(missing.body.message).toContain('Due date, Blok');

    const draft = await create('can', { title: 'Eksik', typeId, draft: true });
    expect(draft.status).toBe(201);
    const draftId = (draft.body as Issue).id;
    expect((await call('can', 'PATCH', `/issues/${draftId}`, { status: 'open' })).status).toBe(400);
    const pub = await call('can', 'PATCH', `/issues/${draftId}`, {
      status: 'open',
      dueDate: '2026-12-31',
      custom: { [blok]: 'B' },
    });
    expect(pub.status).toBe(200);
    expect((await call('can', 'PATCH', `/issues/${draftId}`, { dueDate: null })).status).toBe(400);

    // Kural sonradan geldiyse eksik eski Issue başka alanda düzenlenebilir
    const old = await db.record.findFirstOrThrow({
      where: { projectId: project.id, title: 'Durum' },
    });
    const edit = await call('can', 'PATCH', `/issues/${old.id}`, { title: 'Durum 2' });
    expect(edit.status).toBe(200);

    // Gizli alan zorunlu olamaz
    expect(
      (
        await call('admin', 'PATCH', `/issue-types/${typeId}`, {
          fields: { required: ['priority'], hidden: ['priority'] },
        })
      ).status,
    ).toBe(400);
  });

  it('kullanılmayan alan silinir', async () => {
    const add = await call('admin', 'POST', `/projects/${project.id}/issue-custom-fields`, {
      name: 'Geçici',
      kind: 'date',
    });
    const fid = (add.body as IssueConfig).customFields.find((f) => f.name === 'Geçici')?.id;
    expect((await call('admin', 'DELETE', `/issue-custom-fields/${fid}`)).status).toBe(204);
  });
});
