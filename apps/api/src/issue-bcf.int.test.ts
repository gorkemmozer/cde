// BCF dışa/içe aktarma (dilim 2.7) – gerçek PostgreSQL ve S3 ile. Dışa aktarılan dosya
// `readBcf` ile geri okunur; içe aktarma dosyaları `writeBcf` ile üretilir.
import { randomUUID } from 'node:crypto';
import {
  cameraToBcf,
  type BcfPreview,
  type DocumentItem,
  type Issue,
  type IssueConfig,
  type Project,
} from '@cde/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { readBcf, writeBcf, type BcfTopic } from './bcf/bcf.js';
import { loadConfig } from './config.js';
import { createInfraDeps } from './infra/deps.js';
import { AUDIENCE, createTestKeys, ISSUER } from './test/helpers.js';

const infra = createInfraDeps(loadConfig());
const db = infra.prisma;
const run = randomUUID().slice(0, 8);
let keys: Awaited<ReturnType<typeof createTestKeys>>;
let app: ReturnType<typeof buildApp>;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const COORDS = [0.65, -4.56, 3.55, 1, 0, 0, 0, 1, 0];
const GUID = '0HjntPLoH2bhHmY2o29xU$';

type Who = 'admin' | 'can' | 'mert';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';
const email = (who: Who) => `${who}-${run}@bc.test`;
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function token(who: Who) {
  return keys.sign({
    sub: `bc-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: email(who),
    email_verified: true,
    realm_access: { roles: who === 'admin' ? ['project-creator'] : [] },
  });
}
async function call(who: Who, method: Method, url: string, payload?: object) {
  const res = await app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await token(who)}` },
    ...(payload ? { payload: payload as Record<string, unknown> } : {}),
  });
  return { status: res.statusCode, body: res.body ? res.json() : undefined };
}
async function exportBcf(who: Who, body: object) {
  const res = await app.inject({
    method: 'POST',
    url: `/projects/${project.id}/issues/export`,
    headers: { authorization: `Bearer ${await token(who)}` },
    payload: { format: 'bcf', ...body } as Record<string, unknown>,
  });
  return { status: res.statusCode, headers: res.headers, bytes: new Uint8Array(res.rawPayload) };
}
async function upload(folderId: string, fileName: string, data: Buffer, issueId?: string) {
  const start = await call(
    'admin',
    'POST',
    issueId ? `/issues/${issueId}/attachments/uploads` : `/folders/${folderId}/uploads`,
    { fileName, sizeBytes: data.length },
  );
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
let model: DocumentItem;
let pdf: DocumentItem;
let typeId = '';
let placed: Issue;
let plain: Issue;
const camera = { position: { x: 10, y: 5, z: 10 }, target: { x: 0.15, y: -1.985, z: -8.1 } };
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const preview = (who: Who, bytes: Uint8Array, versionId = model.latestVersion.id) =>
  call(who, 'POST', `/versions/${versionId}/bcf/preview`, { file: b64(bytes) });
const importBcf = (who: Who, bytes: Uint8Array, body: Record<string, unknown>) =>
  call(who, 'POST', `/versions/${model.latestVersion.id}/bcf/import`, {
    file: b64(bytes),
    typeId,
    ...body,
  });
const topic = (over: Partial<BcfTopic> = {}): BcfTopic => ({
  guid: randomUUID(),
  type: 'Clash',
  status: 'Active',
  title: 'Revit’ten gelen çakışma',
  priority: 'Critical',
  index: 1,
  labels: [],
  creationDate: new Date('2026-12-01T10:00:00Z'),
  creationAuthor: 'revit@ornek.test',
  modifiedDate: null,
  dueDate: '2027-01-15',
  assignedTo: email('can'),
  description: 'Kanal kirişi kesiyor',
  comments: [
    {
      guid: randomUUID(),
      date: new Date('2026-12-02T08:00:00Z'),
      author: 'revit@ornek.test',
      text: 'Kot düşürülecek',
    },
  ],
  viewpoints: [
    {
      guid: randomUUID(),
      camera: {
        position: { x: 1, y: 2, z: 3 },
        direction: { x: 0, y: 1, z: 0 },
        up: { x: 0, y: 0, z: 1 },
        fieldOfView: 60,
      },
      selection: [GUID],
      snapshot: { name: 'snapshot.png', bytes: new Uint8Array(PNG) },
    },
  ],
  documents: [],
  ...over,
});

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'can', 'mert'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'BCF', code: `BC-${run}` })).body;
  for (const who of ['can', 'mert'] as const) {
    await call('admin', 'POST', `/projects/${project.id}/members`, { email: email(who) });
    await call('admin', 'PUT', `/folders/${project.rootFolderId}/permissions`, {
      principalType: 'member',
      principalId: id(who),
      level: 'view',
    });
  }
  const perms = `/projects/${project.id}/tools/issues/permissions`;
  await call('admin', 'PUT', perms, {
    principalType: 'member',
    principalId: id('can'),
    level: 'full',
  });
  await call('admin', 'PUT', perms, {
    principalType: 'member',
    principalId: id('mert'),
    level: 'manage',
  });
  model = await upload(project.rootFolderId, 'model.ifc', Buffer.from(`ISO-10303-21; ${run}`));
  pdf = await upload(project.rootFolderId, 'A-101.pdf', Buffer.from(`%PDF-1.4 ${run}`));
  // Dönüştürme worker'da; burada türev hazır ve koordinatları biliniyor sayılır
  await db.derivative.update({
    where: { versionId_kind: { versionId: model.latestVersion.id, kind: 'fragments' } },
    data: {
      status: 'ready',
      storageKey: `derivatives/${run}/model.frag`,
      meta: { coordinates: COORDS },
    },
  });
  typeId =
    ((await call('admin', 'GET', `/projects/${project.id}/issue-config`)).body as IssueConfig)
      .categories[0]?.types[0]?.id ?? '';
  placed = (
    await call('admin', 'POST', `/projects/${project.id}/issues`, {
      title: 'Kiriş bağlantısı',
      typeId,
      priority: 'high',
      assignee: { principalType: 'member', principalId: id('can') },
      placement: {
        kind: 'model',
        versionId: model.latestVersion.id,
        point: camera.target,
        camera,
        guid: GUID,
      },
    })
  ).body;
  await upload(project.rootFolderId, 'cephe.png', PNG, placed.id);
  await upload(project.rootFolderId, 'not.txt', Buffer.from('ek not'), placed.id);
  await call('can', 'POST', `/issues/${placed.id}/comments`, { body: 'Kontrol edildi' });
  plain = (
    await call('admin', 'POST', `/projects/${project.id}/issues`, { title: 'Yerleşimsiz', typeId })
  ).body;
});

afterAll(async () => {
  const ids = Object.values(userId);
  const atts = await db.recordAttachment.findMany({ where: { record: { projectId: project.id } } });
  for (const a of atts) await infra.deps.storage.delete(a.storageKey).catch(() => undefined);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await infra.close();
});

describe('BCF dışa aktarma', () => {
  it('2.1: konu kimliği Issue, kamera IFC dünyasında, seçili eleman, anlık görüntü, yorum, ek', async () => {
    const res = await exportBcf('can', { ids: [placed.id, plain.id], title: 'Koordinasyon' });
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('Koordinasyon.bcf');
    const bcf = readBcf(res.bytes);
    expect(bcf.version).toBe('2.1');
    const t = bcf.topics.find((x) => x.guid === placed.id);
    expect(t).toMatchObject({
      title: 'Kiriş bağlantısı',
      status: 'Open',
      priority: 'High',
      assignedTo: email('can'),
      creationAuthor: email('admin'),
    });
    expect(t?.comments.map((c) => [c.text, c.author])).toEqual([['Kontrol edildi', email('can')]]);
    const vp = t?.viewpoints[0];
    expect(vp?.selection).toEqual([GUID]);
    const expected = cameraToBcf(camera, COORDS);
    expect(vp?.camera?.position.x).toBeCloseTo(expected.position.x, 6);
    expect(vp?.camera?.position.y).toBeCloseTo(expected.position.y, 6);
    expect(vp?.camera?.direction.z).toBeCloseTo(expected.direction.z, 6);
    expect(Buffer.from(vp?.snapshot?.bytes ?? [])).toEqual(PNG);
    expect(t?.documents.map((d) => d.name)).toEqual(['not.txt']);
    expect(bcf.topics.find((x) => x.guid === plain.id)?.viewpoints).toEqual([]);
    const audit = await db.auditLog.findFirst({
      where: { projectId: project.id, action: 'issue.export', actorId: id('can') },
    });
    expect(audit?.data).toMatchObject({ format: 'bcf', bcfVersion: '2.1', count: 2 });
  });

  it('3.0 ve koordinatı bilinmeyen modelde kamerasız (yalnızca seçim) bakış noktası', async () => {
    await db.derivative.update({
      where: { versionId_kind: { versionId: model.latestVersion.id, kind: 'fragments' } },
      data: { meta: { other: true } },
    });
    const bcf = readBcf((await exportBcf('can', { ids: [placed.id], bcfVersion: '3.0' })).bytes);
    expect(bcf.version).toBe('3.0');
    const vp = bcf.topics[0]?.viewpoints[0];
    expect(vp?.camera).toBeNull();
    expect(vp?.snapshot).not.toBeNull();
    await db.derivative.update({
      where: { versionId_kind: { versionId: model.latestVersion.id, kind: 'fragments' } },
      data: { meta: { coordinates: COORDS } },
    });
  });
});

describe('BCF içe aktarma', () => {
  it('yalnızca "Sorunları yönet" ve üstü; IFC olmayan dosyaya ve bozuk dosyaya 400', async () => {
    const bytes = writeBcf([topic()], '2.1');
    expect((await preview('can', bytes)).status).toBe(403);
    expect((await preview('mert', bytes, pdf.latestVersion.id)).body.error).toBe('not_model');
    const bad = await preview('mert', new TextEncoder().encode('zip değil'));
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe('invalid_bcf');
  });

  it('önizleme: yeni konu, dışa aktarılmış Issue ile eşleşme ve konu hataları', async () => {
    const exported = readBcf((await exportBcf('admin', { ids: [placed.id] })).bytes).topics;
    const bytes = writeBcf([topic(), ...exported, topic({ title: ' ' })], '3.0');
    const p = (await preview('mert', bytes)).body as BcfPreview;
    expect(p.version).toBe('3.0');
    expect(p.topics).toHaveLength(3);
    const fresh = p.topics[0];
    expect(fresh).toMatchObject({
      status: 'open',
      priority: 'critical',
      elementGuid: GUID,
      comments: 1,
      attachments: 1,
      existing: null,
      error: null,
    });
    expect(p.topics[1]?.existing).toMatchObject({ id: placed.id, number: placed.number });
    expect(p.topics[2]?.error).toBe('Başlık yok');
  });

  it('yeni konu yerleşim, atanan (e-posta), yorum ve ekle açılır; tekrar alınca çoğalmaz', async () => {
    const t = topic();
    const bytes = writeBcf([t], '2.1');
    const placement = { point: camera.target, camera, guid: GUID };
    const r = await importBcf('mert', bytes, {
      topics: [t.guid],
      placements: { [t.guid]: placement },
    });
    expect(r.status).toBe(200);
    expect(r.body.created).toHaveLength(1);
    const issueId = r.body.created[0] as string;
    const d = (await call('mert', 'GET', `/issues/${issueId}`)).body;
    expect(d.issue).toMatchObject({
      title: 'Revit’ten gelen çakışma',
      status: 'open',
      priority: 'critical',
      dueDate: '2027-01-15',
      assignee: { principalType: 'member', principalId: id('can') },
      placement: { kind: 'model', guid: GUID, versionId: model.latestVersion.id },
    });
    expect(d.attachments.map((a: { name: string }) => a.name)).toEqual(['snapshot.png']);
    const comments = d.activity.filter((a: { kind: string }) => a.kind === 'comment');
    expect(comments[0].data.body).toContain('Kot düşürülecek');
    expect(comments[0].data.body).toContain('revit@ornek.test');
    expect(d.activity.some((a: { kind: string }) => a.kind === 'bcf_import')).toBe(true);
    expect((await db.issue.findUniqueOrThrow({ where: { recordId: issueId } })).bcfGuid).toBe(
      t.guid,
    );
    // Geri dışa aktarıldığında özgün konu kimliği korunur (Revit aynı konuyu tanır)
    const back = readBcf((await exportBcf('mert', { ids: [issueId] })).bytes).topics[0];
    expect(back?.guid).toBe(t.guid);

    // Aynı dosya tekrar: güncellenir, yorum ve ek çoğalmaz; "Kapalı" kapatır
    const again = writeBcf([{ ...t, status: 'Closed', title: 'Çakışma giderildi' }], '2.1');
    const r2 = await importBcf('mert', again, { topics: [t.guid] });
    expect(r2.body).toMatchObject({ created: [], updated: [issueId], failed: [] });
    const d2 = (await call('mert', 'GET', `/issues/${issueId}`)).body;
    expect(d2.issue).toMatchObject({ title: 'Çakışma giderildi', status: 'closed' });
    expect(d2.activity.filter((a: { kind: string }) => a.kind === 'comment')).toHaveLength(1);
    expect(d2.attachments).toHaveLength(1);
    // Yerleşim verilmediyse eskisi korunur
    expect(d2.issue.placement).toMatchObject({ kind: 'model', guid: GUID });
  });

  it('dışa aktarılıp geri alınan Issue aynı kayda yazılır; kendi yorumu tekrar eklenmez', async () => {
    const exported = readBcf((await exportBcf('admin', { ids: [placed.id] })).bytes).topics[0];
    expect(exported).toBeDefined();
    if (!exported) return;
    const edited = { ...exported, description: 'Revit’te düzenlendi' };
    const r = await importBcf('mert', writeBcf([edited], '2.1'), { topics: [placed.id] });
    expect(r.body.updated).toEqual([placed.id]);
    const d = (await call('mert', 'GET', `/issues/${placed.id}`)).body;
    expect(d.issue.description).toBe('Revit’te düzenlendi');
    expect(d.activity.filter((a: { kind: string }) => a.kind === 'comment')).toHaveLength(1);
  });

  it('yalnızca güncelleme için tip gerekmez; yeni konu tipsiz alınmaz', async () => {
    const exported = readBcf((await exportBcf('admin', { ids: [placed.id] })).bytes).topics[0];
    const fresh = topic();
    const bytes = writeBcf([exported as BcfTopic, fresh], '2.1');
    const r = await importBcf('mert', bytes, { typeId: null, topics: [placed.id, fresh.guid] });
    expect(r.status).toBe(200);
    expect(r.body.updated).toEqual([placed.id]);
    expect(r.body.failed).toEqual([{ guid: fresh.guid, message: "Yeni Issue'lar için tip seçin" }]);
  });

  it('silinmiş Issue’ya denk gelen konu alınmaz; görünmeyen/pasif tip reddedilir', async () => {
    await call('admin', 'POST', `/issues/${plain.id}/delete`, {});
    const exported = readBcf((await exportBcf('admin', { ids: [placed.id] })).bytes).topics[0];
    const deletedTopic = { ...(exported as BcfTopic), guid: plain.id, title: 'Yerleşimsiz' };
    const r = await importBcf('mert', writeBcf([deletedTopic], '2.1'), { topics: [plain.id] });
    expect(r.body.failed[0].message).toContain('silinmiş');
    // Kişinin görmediği (gerçek) tip reddedilir
    const c = (await call('admin', 'GET', `/projects/${project.id}/issue-config`))
      .body as IssueConfig;
    const otherType = c.categories[1]?.types[0]?.id;
    await call('admin', 'PUT', `/projects/${project.id}/tools/issues/permissions`, {
      principalType: 'member',
      principalId: id('mert'),
      level: 'manage',
      issueTypes: [otherType],
    });
    const t = topic();
    const other = await importBcf('mert', writeBcf([t], '2.1'), { topics: [t.guid] });
    expect(other.body.error).toBe('invalid_type');
    const audit = await db.auditLog.count({
      where: { projectId: project.id, action: 'issue.bcf.import' },
    });
    expect(audit).toBeGreaterThanOrEqual(3);
  });
});
