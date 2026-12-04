// Damgalar (dilim 2.10e, ADR 0024) – gerçek PostgreSQL ve S3 ile.
import { randomUUID } from 'node:crypto';
import {
  DEFAULT_STAMP_ELEMENTS,
  DEFAULT_STAMP_STYLE,
  type DocumentItem,
  type Markup,
  type MarkupList,
  type Project,
  type StampTemplate,
} from '@cde/shared';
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

type Who = 'admin' | 'ali' | 'veli' | 'can' | 'bora';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function call(who: Who, method: Method, url: string, payload?: object) {
  const token = await keys.sign({
    sub: `st-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: `${who}-${run}@st.test`,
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
async function upload(folderId: string, fileName: string): Promise<DocumentItem> {
  const data = Buffer.from(`%PDF-1.4 ${randomUUID()}`);
  const start = await call('admin', 'POST', `/folders/${folderId}/uploads`, {
    fileName,
    sizeBytes: data.length,
  });
  const parts = await call('admin', 'POST', `/uploads/${start.body.uploadId}/parts`, {
    partNumbers: [1],
  });
  const put = await fetch(parts.body.parts[0].url, { method: 'PUT', body: data });
  return (
    await call('admin', 'POST', `/uploads/${start.body.uploadId}/complete`, {
      parts: [{ partNumber: 1, etag: put.headers.get('etag') ?? '' }],
    })
  ).body;
}

let project: Project;
let other: Project;
let paftalar = '';
let doc: DocumentItem;
let template: StampTemplate;
let stamp: Markup;
const body = {
  name: 'Uygulama onayı',
  elements: DEFAULT_STAMP_ELEMENTS,
  style: DEFAULT_STAMP_STYLE,
};
const box: [[number, number], [number, number]] = [
  [0.5, 0.5],
  [0.8, 0.7],
];

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'ali', 'veli', 'can', 'bora'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Damga', code: `ST-${run}` })).body;
  other = (await call('admin', 'POST', '/projects', { name: 'Başka', code: `SX-${run}` })).body;
  for (const who of ['ali', 'veli', 'can'] as const)
    await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `${who}-${run}@st.test`,
    });
  const company = await db.company.create({
    data: { name: `Örnek Mimarlık ${run}`, nameSearch: `ornek mimarlik ${run}` },
  });
  await db.projectMember.update({
    where: { projectId_userId: { projectId: project.id, userId: id('ali') } },
    data: { companyId: company.id },
  });
  paftalar = (
    await call('admin', 'POST', '/folders', { parentId: project.rootFolderId, name: 'Paftalar' })
  ).body.id;
  for (const [who, level] of [
    ['ali', 'upload'],
    ['veli', 'view'],
    ['can', 'edit'],
  ] as const)
    await call('admin', 'PUT', `/folders/${paftalar}/permissions`, {
      principalType: 'member',
      principalId: id(who),
      level,
    });
  doc = await upload(paftalar, 'A-101.pdf');
});

afterAll(async () => {
  const ids = Object.values(userId);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.company.deleteMany({ where: { name: { endsWith: run } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await infra.close();
});

const list = `/projects/${'{p}'}/stamp-templates`;
const templates = (who: Who) => call(who, 'GET', list.replace('{p}', project.id));

describe('şablonlar', () => {
  it('Yükle seviyesi oluşturur; Görüntüle oluşturamaz; üye olmayan 404', async () => {
    expect((await templates('veli')).body).toMatchObject({ items: [], canCreate: false });
    expect((await call('veli', 'POST', list.replace('{p}', project.id), body)).status).toBe(403);
    expect((await templates('bora')).status).toBe(404);
    const res = await call('ali', 'POST', list.replace('{p}', project.id), body);
    expect(res.status).toBe(201);
    template = res.body;
    expect(template).toMatchObject({ name: 'Uygulama onayı', can: { edit: true } });
    expect((await templates('ali')).body.canCreate).toBe(true);
    // Başlıksız ya da aynı öğe iki kez: 400
    const bad = (elements: object[]) =>
      call('ali', 'POST', list.replace('{p}', project.id), { ...body, elements });
    expect((await bad([{ type: 'company' }])).status).toBe(400);
    expect(
      (
        await bad([
          { type: 'title', text: 'A' },
          { type: 'title', text: 'B' },
        ])
      ).status,
    ).toBe(400);
  });

  it('yalnızca oluşturan ve proje yöneticisi düzenler', async () => {
    const url = `/stamp-templates/${template.id}`;
    expect((await templates('can')).body.items[0].can.edit).toBe(false);
    expect((await call('can', 'PATCH', url, { name: 'X' })).status).toBe(403);
    expect((await call('ali', 'PATCH', url, { name: 'Ön onay' })).body.name).toBe('Ön onay');
    const res = await call('admin', 'PATCH', url, { name: 'Uygulama onayı' });
    expect(res.status).toBe(200);
    // Verilmeyen alan değişmez
    expect(res.body.elements).toEqual(DEFAULT_STAMP_ELEMENTS);
    expect((await call('bora', 'PATCH', url, { name: 'X' })).status).toBe(404);
  });
});

describe('yerleştirme', () => {
  const place = (who: Who, over: object = {}) =>
    call(who, 'POST', `/versions/${doc.latestVersion.id}/stamps`, {
      templateId: template.id,
      page: 1,
      points: box,
      status: 'Onaylandı',
      comments: 'Kapı ölçüsü kontrol edildi',
      ...over,
    });

  it('içerik sunucuda çözülür: şirket, onaylayan ve zaman; yayımlanmış oluşur', async () => {
    const res = await place('ali');
    expect(res.status).toBe(201);
    stamp = res.body;
    expect(stamp).toMatchObject({ published: true, shape: { kind: 'stamp', points: box } });
    if (stamp.shape.kind !== 'stamp') throw new Error('damga değil');
    const lines = Object.fromEntries(stamp.shape.stamp.lines.map((l) => [l.type, l.value]));
    expect(lines).toMatchObject({
      company: `Örnek Mimarlık ${run}`,
      title: 'İnceleme',
      status: 'Onaylandı',
      comments: 'Kapı ölçüsü kontrol edildi',
    });
    expect(stamp.shape.stamp.template).toBe('Uygulama onayı');
    const log = await db.auditLog.findFirst({
      where: { actorId: id('ali'), action: 'markup.create', entityId: stamp.id },
    });
    expect(log?.data).toMatchObject({ kind: 'stamp', template: 'Uygulama onayı' });
  });

  it('şablonda olmayan durum 400; Görüntüle 403; başka projenin şablonu 400', async () => {
    expect((await place('ali', { status: 'Belki' })).status).toBe(400);
    expect((await place('veli')).status).toBe(403);
    const foreign = await call('admin', 'POST', list.replace('{p}', other.id), body);
    expect((await place('ali', { templateId: foreign.body.id })).status).toBe(400);
    // Genel işaretleme uç noktasından damga oluşturulamaz
    const raw = await call('ali', 'POST', `/versions/${doc.latestVersion.id}/markups`, {
      page: 1,
      shape: stamp.shape,
      style: stamp.style,
    });
    expect(raw.status).toBe(400);
  });

  it('görüntüleyen görür; yalnızca taşınır; içerik, stil, boyut ve yayım değişmez', async () => {
    const asVeli = (await call('veli', 'GET', `/versions/${doc.latestVersion.id}/markups`))
      .body as MarkupList;
    expect(asVeli.items.map((m) => m.id)).toContain(stamp.id);
    expect(asVeli.canStamp).toBe(false);
    expect(
      (await call('ali', 'GET', `/versions/${doc.latestVersion.id}/markups`)).body.canStamp,
    ).toBe(true);

    const url = `/markups/${stamp.id}`;
    if (stamp.shape.kind !== 'stamp') throw new Error('damga değil');
    const moved = {
      ...stamp.shape,
      points: [
        [0.1, 0.1],
        [0.4, 0.3],
      ],
    };
    expect((await call('ali', 'PATCH', url, { shape: moved })).status).toBe(200);
    const changed = {
      ...moved,
      stamp: { ...stamp.shape.stamp, lines: [{ type: 'title', value: 'Sahte' }] },
    };
    expect((await call('ali', 'PATCH', url, { shape: changed })).status).toBe(400);
    const resized = {
      ...moved,
      points: [
        [0.1, 0.1],
        [0.9, 0.9],
      ],
    };
    expect((await call('ali', 'PATCH', url, { shape: resized })).status).toBe(400);
    expect(
      (await call('ali', 'PATCH', url, { style: { ...stamp.style, stroke: '#000000' } })).status,
    ).toBe(400);
    expect((await call('ali', 'PATCH', url, { published: false })).status).toBe(400);
    // Geçerli bir taşımayla birlikte de stil değişmez, yayımdan kaldırılmaz
    const again = {
      ...moved,
      points: [
        [0.2, 0.2],
        [0.5, 0.4],
      ],
    };
    expect(
      (await call('ali', 'PATCH', url, { shape: again, style: { ...stamp.style, width: 9 } }))
        .status,
    ).toBe(400);
    expect((await call('ali', 'PATCH', url, { shape: again, published: false })).status).toBe(400);
  });

  it('yeni sürüme aktarılmaz; şablon silinince yerleştirilen damga kalır', async () => {
    const v2 = await upload(paftalar, 'A-101.pdf');
    const items = (await call('ali', 'GET', `/versions/${v2.latestVersion.id}/markups`)).body
      .items as Markup[];
    expect(items.some((m) => m.shape.kind === 'stamp')).toBe(false);

    expect((await call('can', 'DELETE', `/stamp-templates/${template.id}`)).status).toBe(403);
    expect((await call('ali', 'DELETE', `/stamp-templates/${template.id}`)).status).toBe(204);
    const v1 = (await call('ali', 'GET', `/versions/${doc.latestVersion.id}/markups`)).body
      .items as Markup[];
    expect(v1.map((m) => m.id)).toContain(stamp.id);
  });
});
