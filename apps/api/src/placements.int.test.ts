// Issue yerleşimleri / PDF pinleri (dilim 2.4a) – gerçek PostgreSQL ve S3 ile.
import { randomUUID } from 'node:crypto';
import type { DocumentItem, Issue, IssueCategory, Project } from '@cde/shared';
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

type Who = 'admin' | 'ali' | 'can' | 'bora' | 'deniz';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';

async function call(
  who: Who,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  payload?: object,
) {
  const token = await keys.sign({
    sub: `pl-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: `${who}-${run}@pl.test`,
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
let typeId: string;
let pafta: DocumentItem;
let paftaV2: DocumentItem;
let gizli: DocumentItem;
let model: DocumentItem;
let issue: Issue;
const pin = (versionId: string, over: Record<string, unknown> = {}) => ({
  kind: 'pdf',
  versionId,
  page: 2,
  x: 0.25,
  y: 0.75,
  ...over,
});

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'ali', 'can', 'bora', 'deniz'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Pinler', code: `PL-${run}` })).body;
  for (const who of ['ali', 'can', 'bora', 'deniz'] as const)
    await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `${who}-${run}@pl.test`,
    });
  const folder = (name: string) =>
    call('admin', 'POST', '/folders', { parentId: project.rootFolderId, name });
  const paftalar = (await folder('Paftalar')).body.id;
  const gizliKlasor = (await folder('Gizli')).body.id;
  // ali, can, deniz Paftalar'ı görür; bora hiçbir klasörü görmez
  for (const who of ['ali', 'can', 'deniz'] as const)
    await call('admin', 'PUT', `/folders/${paftalar}/permissions`, {
      principalType: 'member',
      principalId: id(who),
      level: 'view',
    });
  const perms = `/projects/${project.id}/tools/issues/permissions`;
  await call('admin', 'PUT', perms, {
    principalType: 'member',
    principalId: id('ali'),
    level: 'companyAssign',
  });
  await call('admin', 'PUT', perms, {
    principalType: 'member',
    principalId: id('can'),
    level: 'full',
  });
  await call('admin', 'PUT', perms, {
    principalType: 'member',
    principalId: id('bora'),
    level: 'full',
  });
  pafta = await upload(paftalar, 'A-101.pdf');
  paftaV2 = await upload(paftalar, 'A-101.pdf');
  gizli = await upload(gizliKlasor, 'gizli.pdf');
  model = await upload(paftalar, 'model.ifc');
  const cats = (await call('ali', 'GET', `/projects/${project.id}/issue-types`))
    .body as IssueCategory[];
  typeId = cats[0]?.types[0]?.id ?? '';
});

afterAll(async () => {
  const ids = Object.values(userId);
  const versions = await db.version.findMany({ where: { document: { projectId: project.id } } });
  for (const v of versions) await infra.deps.storage.delete(v.storageKey).catch(() => undefined);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await infra.close();
});

describe('yerleşim oluşturma', () => {
  it('PDF sürümüne pinli Issue açılır; çıktıda dosya, sürüm, sayfa ve oran', async () => {
    const res = await call('ali', 'POST', `/projects/${project.id}/issues`, {
      title: 'Kapı ölçüsü',
      typeId,
      placement: pin(pafta.latestVersion.id),
    });
    expect(res.status).toBe(201);
    issue = res.body;
    expect(issue.placement).toEqual({
      kind: 'pdf',
      versionId: pafta.latestVersion.id,
      page: 2,
      x: 0.25,
      y: 0.75,
      documentId: pafta.id,
      documentName: 'A-101.pdf',
      versionNumber: 1,
    });
    expect(issue.placementHidden).toBe(false);
  });

  it('görmediği dosyaya 404, PDF olmayana 400, sınır dışı oran 400, başka projenin sürümü 404', async () => {
    const make = (placement: object) =>
      call('ali', 'POST', `/projects/${project.id}/issues`, { title: 'x', typeId, placement });
    expect((await make(pin(gizli.latestVersion.id))).status).toBe(404);
    expect((await make(pin(model.latestVersion.id))).body.error).toBe('not_placeable');
    expect((await make(pin(pafta.latestVersion.id, { x: 1.2 }))).status).toBe(400);
    expect((await make(pin(randomUUID()))).status).toBe(404);
  });

  it("kişinin görebildiği ama başka projedeki PDF'e pin konamaz (404)", async () => {
    const other = (await call('admin', 'POST', '/projects', { name: 'Diğer', code: `PL2-${run}` }))
      .body as Project;
    await call('admin', 'POST', `/projects/${other.id}/members`, {
      email: `ali-${run}@pl.test`,
      rootLevel: 'view',
    });
    const doc = await upload(other.rootFolderId, 'B-201.pdf');
    expect((await call('ali', 'GET', `/versions/${doc.latestVersion.id}/view-url`)).status).toBe(
      200,
    );
    const res = await call('ali', 'POST', `/projects/${project.id}/issues`, {
      title: 'x',
      typeId,
      placement: pin(doc.latestVersion.id),
    });
    expect(res.status).toBe(404);
  });
});

describe('görünürlük', () => {
  it("dosyayı göremeyen Issue'yu görür ama yerleşimi görmez", async () => {
    const asBora = (await call('bora', 'GET', `/issues/${issue.id}`)).body.issue as Issue;
    expect(asBora).toMatchObject({ placement: null, placementHidden: true });
    const asCan = (await call('can', 'GET', `/issues/${issue.id}`)).body.issue as Issue;
    expect(asCan.placement?.documentName).toBe('A-101.pdf');
  });

  it("dosyanın pinleri: tüm sürümlerdeki Issue'lar; dosyayı göremeyene 404; araç yetkisi yoksa boş", async () => {
    const onV2 = await call('can', 'GET', `/versions/${paftaV2.latestVersion.id}/issues`);
    expect(onV2.status).toBe(200);
    expect(onV2.body.items.map((i: Issue) => i.id)).toEqual([issue.id]);
    expect(onV2.body.canCreate).toBe(true);
    expect((await call('bora', 'GET', `/versions/${pafta.latestVersion.id}/issues`)).status).toBe(
      404,
    );
    expect((await call('deniz', 'GET', `/versions/${pafta.latestVersion.id}/issues`)).body).toEqual(
      { items: [], canCreate: false },
    );
  });
});

describe('3B yerleşim (dilim 2.4b)', () => {
  const modelPin = (versionId: string, over: Record<string, unknown> = {}) => ({
    kind: 'model',
    versionId,
    point: { x: 1.5, y: 2.25, z: -3 },
    camera: { position: { x: 10, y: 10, z: 10 }, target: { x: 1.5, y: 2.25, z: -3 } },
    guid: '3cUkl32yn9qRSPvBJVyWNo',
    ...over,
  });

  it('IFC modelinde nokta, kamera ve eleman kimliği saklanır', async () => {
    const res = await call('ali', 'POST', `/projects/${project.id}/issues`, {
      title: 'Kiriş çakışması',
      typeId,
      placement: modelPin(model.latestVersion.id),
    });
    expect(res.status).toBe(201);
    expect(res.body.placement).toEqual({
      kind: 'model',
      versionId: model.latestVersion.id,
      point: { x: 1.5, y: 2.25, z: -3 },
      camera: { position: { x: 10, y: 10, z: 10 }, target: { x: 1.5, y: 2.25, z: -3 } },
      guid: '3cUkl32yn9qRSPvBJVyWNo',
      documentId: model.id,
      documentName: 'model.ifc',
      versionNumber: 1,
    });
    const pins = await call('can', 'GET', `/versions/${model.latestVersion.id}/issues`);
    expect(pins.body.items.map((i: Issue) => i.title)).toEqual(['Kiriş çakışması']);
  });

  it("3B yerleşim PDF'e, PDF yerleşimi IFC'ye konamaz; sayı olmayan koordinat 400", async () => {
    const make = (placement: object) =>
      call('ali', 'POST', `/projects/${project.id}/issues`, { title: 'x', typeId, placement });
    expect((await make(modelPin(paftaV2.latestVersion.id))).body.error).toBe('not_placeable');
    expect((await make(pin(model.latestVersion.id))).body.error).toBe('not_placeable');
    expect(
      (await make(modelPin(model.latestVersion.id, { point: { x: 'a', y: 0, z: 0 } }))).status,
    ).toBe(400);
  });

  it('kamera değişikliği yerleşim değişikliği sayılır ve etkinliğe yazılır', async () => {
    const created = (
      await call('ali', 'POST', `/projects/${project.id}/issues`, {
        title: 'Kamera',
        typeId,
        placement: modelPin(model.latestVersion.id),
      })
    ).body as Issue;
    await call('ali', 'PATCH', `/issues/${created.id}`, {
      placement: modelPin(model.latestVersion.id, {
        camera: { position: { x: 0, y: 5, z: 0 }, target: { x: 0, y: 0, z: 0 } },
      }),
    });
    const detail = (await call('ali', 'GET', `/issues/${created.id}`)).body;
    const acts = detail.activity.filter(
      (a: { data: { field?: string } }) => a.data.field === 'placement',
    );
    expect(acts).toHaveLength(1);
    expect(detail.issue.placement.camera.position).toEqual({ x: 0, y: 5, z: 0 });
  });
});

describe('yerleşimi değiştirme', () => {
  it('yeni sürüme taşınır ve etkinliğe yazılır; kaldırılır; düzenleyemeyen değiştiremez', async () => {
    expect((await call('can', 'PATCH', `/issues/${issue.id}`, { placement: null })).status).toBe(
      403,
    );
    const moved = await call('ali', 'PATCH', `/issues/${issue.id}`, {
      placement: pin(paftaV2.latestVersion.id),
    });
    expect(moved.body.placement).toMatchObject({ versionNumber: 2, page: 2 });
    const detail = (await call('ali', 'GET', `/issues/${issue.id}`)).body;
    const act = detail.activity.find(
      (a: { data: { field?: string } }) => a.data.field === 'placement',
    );
    expect(act.data).toEqual({
      field: 'placement',
      from: 'A-101.pdf v1 s.2',
      to: 'A-101.pdf v2 s.2',
      hidden: false,
    });
    // Aynı yere tekrar koymak etkinlik üretmez
    await call('ali', 'PATCH', `/issues/${issue.id}`, { placement: pin(paftaV2.latestVersion.id) });
    const again = (await call('ali', 'GET', `/issues/${issue.id}`)).body;
    expect(
      again.activity.filter((a: { data: { field?: string } }) => a.data.field === 'placement'),
    ).toHaveLength(1);
    const removed = await call('ali', 'PATCH', `/issues/${issue.id}`, { placement: null });
    expect(removed.body).toMatchObject({ placement: null, placementHidden: false });
    expect(
      (await call('can', 'GET', `/versions/${pafta.latestVersion.id}/issues`)).body.items,
    ).toEqual([]);
  });

  it('silinen dosyadaki yerleşim gizlenir', async () => {
    await call('ali', 'PATCH', `/issues/${issue.id}`, { placement: pin(pafta.latestVersion.id) });
    await call('admin', 'DELETE', `/documents/${pafta.id}`);
    const after = (await call('can', 'GET', `/issues/${issue.id}`)).body.issue as Issue;
    expect(after).toMatchObject({ placement: null, placementHidden: true });
  });
});
