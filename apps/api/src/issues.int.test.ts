// Issues çekirdeği (dilim 2.3a) – gerçek PostgreSQL, S3 ve Redis ile.
import { randomUUID } from 'node:crypto';
import type { Issue, IssueCategory, Project } from '@cde/shared';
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

type Who = 'admin' | 'ali' | 'ayse' | 'can' | 'mert' | 'bora' | 'outsider';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function call(who: Who, method: Method, url: string, payload?: object) {
  const token = await keys.sign({
    sub: `is-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: `${who}-${run}@is.test`,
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
let typeId: string;
const create = (who: Who, body: Record<string, unknown>) =>
  call(who, 'POST', `/projects/${project.id}/issues`, { typeId, ...body });
const list = async (who: Who, query = '') =>
  (await call(who, 'GET', `/projects/${project.id}/issues${query}`)).body as {
    items: Issue[];
    myLevel: string;
  };
const member = (who: Who) => ({ principalType: 'member', principalId: id(who) });

async function upload(
  who: Who,
  issueId: string,
  fileName: string,
  data = Buffer.from(randomUUID()),
) {
  const start = await call(who, 'POST', `/issues/${issueId}/attachments/uploads`, {
    fileName,
    sizeBytes: data.length,
  });
  if (start.status !== 201) return start;
  const parts = await call(who, 'POST', `/uploads/${start.body.uploadId}/parts`, {
    partNumbers: [1],
  });
  const put = await fetch(parts.body.parts[0].url, { method: 'PUT', body: data });
  return call(who, 'POST', `/uploads/${start.body.uploadId}/complete`, {
    parts: [{ partNumber: 1, etag: put.headers.get('etag') ?? '' }],
  });
}

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'ali', 'ayse', 'can', 'mert', 'bora', 'outsider'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Issues', code: `IS-${run}` })).body;
  companyA = (await call('admin', 'POST', '/companies', { name: `IS A ${run}` })).body.id;
  companyB = (await call('admin', 'POST', '/companies', { name: `IS B ${run}` })).body.id;
  const add = (who: Who, companyId: string | null) =>
    call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `${who}-${run}@is.test`,
      companyId,
    });
  await add('ali', companyA);
  await add('ayse', companyA);
  await add('can', companyB);
  await add('mert', companyB);
  await add('bora', companyB);
  const perm = (principalType: string, principalId: string, level: string) =>
    call('admin', 'PUT', `/projects/${project.id}/tools/issues/permissions`, {
      principalType,
      principalId,
      level,
    });
  await perm('company', companyA, 'company');
  await perm('member', id('can'), 'full');
  await perm('member', id('mert'), 'manage');
});

afterAll(async () => {
  const ids = Object.values(userId);
  const atts = await db.recordAttachment.findMany({ where: { record: { projectId: project.id } } });
  for (const a of atts) await infra.deps.storage.delete(a.storageKey).catch(() => undefined);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.company.deleteMany({ where: { name: { endsWith: run } } });
  await app.close();
  await infra.close();
});

describe('kategori ve tipler', () => {
  it('varsayılan liste kurulur (Türkçe sıralamayla); eşzamanlı ilk istekte tekrar oluşmaz', async () => {
    const [a, b] = await Promise.all([
      call('ali', 'GET', `/projects/${project.id}/issue-types`),
      call('can', 'GET', `/projects/${project.id}/issue-types`),
    ]);
    expect(a.status).toBe(200);
    const cats = a.body as IssueCategory[];
    expect(cats.map((c) => c.name)).toEqual(['Design', 'Health and safety', 'Quality', 'Site']);
    expect(b.body).toHaveLength(4);
    typeId =
      cats.find((c) => c.name === 'Quality')?.types.find((t) => t.name === 'Incomplete work')?.id ??
      '';
    expect(typeId).not.toBe('');
  });

  it('yalnızca araç yöneticisi ekler/değiştirir; pasif tiple Issue açılamaz', async () => {
    expect(
      (await call('mert', 'POST', `/projects/${project.id}/issue-categories`, { name: 'Mekanik' }))
        .status,
    ).toBe(403);
    const cats = (
      await call('admin', 'POST', `/projects/${project.id}/issue-categories`, { name: 'Mekanik' })
    ).body as IssueCategory[];
    const mekanik = cats.find((c) => c.name === 'Mekanik');
    expect(
      (await call('admin', 'POST', `/projects/${project.id}/issue-categories`, { name: 'MEKANİK' }))
        .status,
    ).toBe(409);
    const withType = (
      await call('admin', 'POST', `/issue-categories/${mekanik?.id}/types`, {
        name: 'Sızdırmazlık',
      })
    ).body as IssueCategory[];
    const t = withType.find((c) => c.name === 'Mekanik')?.types[0];
    expect(t?.name).toBe('Sızdırmazlık');
    await call('admin', 'PATCH', `/issue-types/${t?.id}`, { active: false });
    expect((await create('ali', { title: 'x', typeId: t?.id })).body.error).toBe('inactive_type');
  });
});

let shared: Issue; // ali → şirket A'ya atanmış
let draft: Issue;

describe('oluşturma ve görünürlük', () => {
  it('erişimi olmayan açamaz; üye olmayan 404', async () => {
    expect((await create('bora', { title: 'x' })).status).toBe(403);
    expect((await create('outsider', { title: 'x' })).status).toBe(404);
  });

  it('"Kendi şirketi" yalnızca kendi şirketine/üyelerine atar ve izleyici ekler', async () => {
    expect(
      (
        await create('ali', {
          title: 'x',
          assignee: { principalType: 'company', principalId: companyB },
        })
      ).status,
    ).toBe(403);
    expect((await create('ali', { title: 'x', watchers: [member('can')] })).status).toBe(403);
    const res = await create('ali', {
      title: 'Bodrum kat ısı yalıtımı eksik',
      assignee: { principalType: 'company', principalId: companyA },
      watchers: [member('ayse')],
      priority: 'high',
      dueDate: '2020-01-01',
    });
    expect(res.status).toBe(201);
    shared = res.body;
    expect(shared).toMatchObject({
      number: 1,
      status: 'open',
      priority: 'high',
      type: { name: 'Incomplete work', category: 'Quality' },
      assignee: { principalType: 'company', name: `IS A ${run}` },
      can: { edit: true, comment: true, publish: false },
    });
    expect(shared.publishedAt).not.toBeNull();
  });

  it('kişi atanınca otomatik izleyici olur', async () => {
    const res = await create('mert', { title: 'Mert → Can', assignee: member('can') });
    expect(res.body.watchers.map((w: { principalId: string }) => w.principalId)).toEqual([
      id('can'),
    ]);
  });

  it('taslağı yalnızca oluşturan, ilgililer ve yönet+ görür', async () => {
    draft = (await create('ali', { title: 'Taslak not', draft: true })).body;
    expect(draft).toMatchObject({ status: 'draft', publishedAt: null, can: { publish: true } });
    expect((await call('can', 'GET', `/issues/${draft.id}`)).status).toBe(404);
    expect((await call('mert', 'GET', `/issues/${draft.id}`)).status).toBe(200);
    expect((await list('can')).items.map((i) => i.id)).not.toContain(draft.id);
  });

  it('şirket seviyesi şirketine atananı görür, başkasınınkini görmez; tüm görünürlük yayımlanmışları görür', async () => {
    expect((await list('ayse')).items.map((i) => i.number)).toEqual([1]);
    expect((await list('can')).items.map((i) => i.title)).toEqual(
      expect.arrayContaining(['Bodrum kat ısı yalıtımı eksik', 'Mert → Can']),
    );
    // ali (şirket A) Mert'in Can'a atadığını görmez
    expect((await list('ali')).items.map((i) => i.title)).not.toContain('Mert → Can');
    expect(
      (
        await call(
          'ali',
          'GET',
          `/issues/${(await list('can')).items.find((i) => i.title === 'Mert → Can')?.id}`,
        )
      ).status,
    ).toBe(404);
    expect((await list('bora')).items).toEqual([]);
    expect((await list('bora')).myLevel).toBe('none');
  });
});

describe('liste süzgeçleri', () => {
  it('durum, bana atananlar, termini geçmiş ve Türkçe/aksansız arama', async () => {
    expect((await list('mert', '?status=draft')).items.map((i) => i.id)).toEqual([draft.id]);
    expect((await list('can', '?assignedToMe=true')).items.map((i) => i.title)).toEqual([
      'Mert → Can',
    ]);
    expect((await list('ali', '?assignedToMe=true')).items.map((i) => i.number)).toEqual([1]);
    expect((await list('mert', '?overdue=true')).items.map((i) => i.number)).toEqual([1]);
    expect((await list('mert', '?q=ISI%20YALITIMI')).items.map((i) => i.number)).toEqual([1]);
    expect((await list('mert', '?q=isi%20yalitimi')).items.map((i) => i.number)).toEqual([1]);
    expect(
      (await call('mert', 'GET', `/projects/${project.id}/issues?status=bilinmez`)).status,
    ).toBe(400);
  });
});

describe('güncelleme, durum ve yorum', () => {
  it('tüm görünürlük oluşturmadığı/atanmadığı kaydı düzenleyemez ama yorum yazar', async () => {
    expect((await call('can', 'PATCH', `/issues/${shared.id}`, { title: 'x' })).status).toBe(403);
    expect(
      (await call('can', 'POST', `/issues/${shared.id}/comments`, { body: 'Bakıyorum' })).status,
    ).toBe(201);
    expect(
      (await call('bora', 'POST', `/issues/${shared.id}/comments`, { body: 'x' })).status,
    ).toBe(404);
  });

  it('düzenleme etkinlik geçmişine alan alan yazılır', async () => {
    const res = await call('ali', 'PATCH', `/issues/${shared.id}`, {
      title: 'Bodrum yalıtımı',
      priority: 'critical',
    });
    expect(res.body).toMatchObject({ title: 'Bodrum yalıtımı', priority: 'critical' });
    const detail = (await call('ali', 'GET', `/issues/${shared.id}`)).body;
    const fields = detail.activity
      .filter((a: { kind: string }) => a.kind === 'field')
      .map((a: { data: { field: string } }) => a.data.field);
    expect(fields).toEqual(expect.arrayContaining(['title', 'priority']));
    expect(detail.activity.find((a: { kind: string }) => a.kind === 'comment').data.body).toBe(
      'Bakıyorum',
    );
    expect(detail.activity[0].kind).toBe('created');
  });

  it('durum geçişleri: oluşturan yayımlar, taslağa dönüş yönet+, etkin olmayan durum yok', async () => {
    const pub = await call('ali', 'PATCH', `/issues/${draft.id}`, { status: 'open' });
    expect(pub.body).toMatchObject({ status: 'open' });
    expect(pub.body.publishedAt).not.toBeNull();
    expect((await call('ali', 'PATCH', `/issues/${draft.id}`, { status: 'draft' })).status).toBe(
      403,
    );
    expect(
      (await call('mert', 'PATCH', `/issues/${draft.id}`, { status: 'draft' })).body.publishedAt,
    ).toBeNull();
    expect(
      (await call('mert', 'PATCH', `/issues/${shared.id}`, { status: 'disputed' })).status,
    ).toBe(403);
    expect(
      (await call('ali', 'PATCH', `/issues/${shared.id}`, { status: 'closed' })).body.status,
    ).toBe('closed');
  });

  it('atananı değiştirmek de "kendi şirketi" kuralına uyar', async () => {
    expect(
      (await call('ali', 'PATCH', `/issues/${shared.id}`, { assignee: member('can') })).status,
    ).toBe(403);
    const ok = await call('ali', 'PATCH', `/issues/${shared.id}`, { assignee: member('ayse') });
    expect(ok.body.assignee).toMatchObject({ principalId: id('ayse') });
    expect(ok.body.watchers.map((w: { principalId: string }) => w.principalId)).toContain(
      id('ayse'),
    );
  });
});

describe('bildirimler', () => {
  it('atanan, yorum ve yayımlama bildirim üretir; işlemi yapana gitmez; taslakta gitmez', async () => {
    const before = await db.notification.count({ where: { userId: id('can') } });
    const issue = (await create('mert', { title: 'Bildirim', assignee: member('can') }))
      .body as Issue;
    const forCan = await db.notification.findMany({
      where: { userId: id('can'), recordId: issue.id },
    });
    expect(forCan.map((n) => n.kind)).toEqual(['record.assigned']);
    await call('can', 'POST', `/issues/${issue.id}/comments`, { body: 'Tamam' });
    expect(
      (await db.notification.findMany({ where: { recordId: issue.id, userId: id('mert') } })).map(
        (n) => n.kind,
      ),
    ).toEqual(['record.comment']);
    expect(
      await db.notification.count({
        where: { recordId: issue.id, userId: id('can'), kind: 'record.comment' },
      }),
    ).toBe(0);
    const d = (
      await create('mert', { title: 'Taslak bildirimsiz', draft: true, assignee: member('can') })
    ).body as Issue;
    expect(await db.notification.count({ where: { recordId: d.id } })).toBe(0);
    await call('mert', 'PATCH', `/issues/${d.id}`, { status: 'open' });
    expect(
      (await db.notification.findMany({ where: { recordId: d.id } })).map((n) => n.kind),
    ).toEqual(['record.published']);
    expect(await db.notification.count({ where: { userId: id('can') } })).toBeGreaterThan(before);
  });
});

describe('ekler', () => {
  it('düzenleyebilen yükler; görsel tarayıcıda açılır, PDF açılmaz; görebilen indirir', async () => {
    const png = await upload('ali', shared.id, 'foto.png');
    expect(png).toMatchObject({
      status: 201,
      body: { name: 'foto.png', contentType: 'image/png' },
    });
    const pdf = await upload('ali', shared.id, 'rapor.pdf');
    expect((await upload('can', shared.id, 'x.png')).status).toBe(403);
    expect((await upload('bora', shared.id, 'x.png')).status).toBe(404);
    expect((await call('can', 'GET', `/attachments/${png.body.id}/view-url`)).status).toBe(200);
    expect((await call('can', 'GET', `/attachments/${pdf.body.id}/view-url`)).body.error).toBe(
      'not_viewable',
    );
    const dl = await call('can', 'GET', `/attachments/${pdf.body.id}/download`);
    expect(dl.status).toBe(200);
    expect((await call('bora', 'GET', `/attachments/${pdf.body.id}/download`)).status).toBe(404);
    const detail = (await call('ayse', 'GET', `/issues/${shared.id}`)).body;
    expect(detail.attachments.map((a: { name: string }) => a.name)).toEqual([
      'foto.png',
      'rapor.pdf',
    ]);
    expect(
      (
        await call('ali', 'POST', `/issues/${shared.id}/attachments/uploads`, {
          fileName: 'b.zip',
          sizeBytes: 300 * 1024 * 1024,
        })
      ).status,
    ).toBe(400);
  });

  it('eki yükleyen (düzenleyebiliyorsa) veya yönet+ siler', async () => {
    const att = (await call('ali', 'GET', `/issues/${shared.id}`)).body.attachments[0];
    expect((await call('can', 'DELETE', `/attachments/${att.id}`)).status).toBe(403);
    expect((await call('ali', 'DELETE', `/attachments/${att.id}`)).status).toBe(204);
    expect((await call('ali', 'GET', `/issues/${shared.id}`)).body.attachments).toHaveLength(1);
    expect((await call('ali', 'GET', `/attachments/${att.id}/download`)).status).toBe(404);
  });
});

describe('işlem kaydı', () => {
  it('Issue işlemleri kaydedilir', async () => {
    const actions = new Set(
      (
        await db.auditLog.findMany({ where: { projectId: project.id }, select: { action: true } })
      ).map((l) => l.action),
    );
    for (const a of [
      'issue.create',
      'issue.update',
      'issue.comment',
      'issue.category.create',
      'issue.type.create',
      'issue.type.update',
      'attachment.create',
      'attachment.view',
      'attachment.download',
      'attachment.delete',
      'upload.start',
    ])
      expect(actions, a).toContain(a);
  });
});
