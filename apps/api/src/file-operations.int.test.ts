// Dosya işlemleri (ADR 0011, dilim 1.7c): adlandır, taşı, kopyala, sil/geri yükle, kilit,
// önceki sürümü güncel yap, klasör işlemleri – gerçek PostgreSQL, S3 ve Redis ile.
import { randomUUID } from 'node:crypto';
import { convertJobId, QUEUES, type DocumentItem, type Project } from '@cde/shared';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createInfraDeps } from './infra/deps.js';
import { AUDIENCE, createTestKeys, ISSUER } from './test/helpers.js';

const config = loadConfig();
const infra = createInfraDeps(config);
const db = infra.prisma;
const run = randomUUID().slice(0, 8);
const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
const convertQueue = new Queue(QUEUES.convert, { connection: redis });
let keys: Awaited<ReturnType<typeof createTestKeys>>;
let app: ReturnType<typeof buildApp>;

type Who = 'admin' | 'editor' | 'uploader' | 'viewer' | 'outsider';
const userId: Partial<Record<Who, string>> = {};
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function call(who: Who, method: Method, url: string, payload?: object) {
  const token = await keys.sign({
    sub: `fo-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    email: `${who}-${run}@fo.test`,
    name: `${who} kişi`,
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

async function upload(who: Who, folderId: string, fileName: string, text = randomUUID()) {
  const data = Buffer.from(text);
  const start = await call(who, 'POST', `/folders/${folderId}/uploads`, {
    fileName,
    sizeBytes: data.length,
  });
  if (start.status !== 201) return start;
  const { uploadId } = start.body;
  const urls = await call(who, 'POST', `/uploads/${uploadId}/parts`, { partNumbers: [1] });
  const put = await fetch(urls.body.parts[0].url, { method: 'PUT', body: data });
  const etag = put.headers.get('etag') ?? '';
  return call(who, 'POST', `/uploads/${uploadId}/complete`, { parts: [{ partNumber: 1, etag }] });
}

let project: Project;
let folderA: string;
let folderB: string;
let plan: DocumentItem; // editor'un
let mine: DocumentItem; // uploader'ın
const list = async (who: Who, folderId: string) =>
  (await call(who, 'GET', `/folders/${folderId}`)).body;
const docNames = async (folderId: string) =>
  ((await list('admin', folderId)).documents as DocumentItem[]).map((d) => d.name);

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'editor', 'uploader', 'viewer', 'outsider'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (
    await call('admin', 'POST', '/projects', { name: 'Dosya işlemleri', code: `FO-${run}` })
  ).body;
  for (const [who, rootLevel] of [
    ['editor', 'edit'],
    ['uploader', 'upload'],
    ['viewer', 'download'],
  ] as const) {
    await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `${who}-${run}@fo.test`,
      rootLevel,
    });
  }
  folderA = (await call('admin', 'POST', '/folders', { parentId: project.rootFolderId, name: 'A' }))
    .body.id;
  folderB = (await call('admin', 'POST', '/folders', { parentId: project.rootFolderId, name: 'B' }))
    .body.id;
  plan = (await upload('editor', folderA, 'plan.pdf')).body;
  mine = (await upload('uploader', folderA, 'mine.pdf')).body;
});

afterAll(async () => {
  const ids = Object.values(userId);
  const versions = await db.version.findMany({
    where: { document: { projectId: project.id } },
    select: { id: true, storageKey: true },
  });
  for (const v of versions) {
    await infra.deps.storage.delete(v.storageKey).catch(() => undefined);
    await convertQueue
      .remove(convertJobId({ versionId: v.id, kind: 'fragments' }))
      .catch(() => undefined);
  }
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await convertQueue.close();
  await redis.quit();
  await app.close();
  await infra.close();
});

describe('yeniden adlandırma', () => {
  it('Oluştur + Yükle kendi dosyasını adlandırır, başkasınınkini adlandıramaz', async () => {
    const own = await call('uploader', 'PATCH', `/documents/${mine.id}`, { name: 'benim.pdf' });
    expect(own).toMatchObject({
      status: 200,
      body: { name: 'benim.pdf', createdById: userId.uploader },
    });
    expect(
      (await call('uploader', 'PATCH', `/documents/${plan.id}`, { name: 'x.pdf' })).status,
    ).toBe(403);
    expect((await call('viewer', 'PATCH', `/documents/${mine.id}`, { name: 'x.pdf' })).status).toBe(
      403,
    );
    expect(
      (await call('outsider', 'PATCH', `/documents/${mine.id}`, { name: 'x.pdf' })).status,
    ).toBe(404);
  });

  it('Düzenle herkesinkini adlandırır; aynı ad 409; arama yeni adı bulur', async () => {
    expect(
      (await call('editor', 'PATCH', `/documents/${mine.id}`, { name: 'Çizim Ö.pdf' })).status,
    ).toBe(200);
    expect(
      (await call('editor', 'PATCH', `/documents/${plan.id}`, { name: 'Çizim Ö.pdf' })).status,
    ).toBe(409);
    const found = await call('viewer', 'GET', `/projects/${project.id}/search?q=cizim%20o`);
    expect(found.body.documents.map((d: { document: { id: string } }) => d.document.id)).toEqual([
      mine.id,
    ]);
    expect(
      (await call('editor', 'PATCH', `/documents/${plan.id}`, { name: 'a/b.pdf' })).status,
    ).toBe(400);
  });
});

describe('kilit', () => {
  it('Düzenle kilitler; kilit başkasının değişikliklerini ve yeni sürümü engeller (423)', async () => {
    const lock = await call('editor', 'PUT', `/documents/${plan.id}/lock`, { locked: true });
    expect(lock.body.lock).toMatchObject({ by: { id: userId.editor, name: 'editor kişi' } });
    // Yükleme daha başlarken reddedilir (S3'e boşuna veri gitmez)
    const start = await call('uploader', 'POST', `/folders/${folderA}/uploads`, {
      fileName: 'plan.pdf',
      sizeBytes: 10,
    });
    expect(start).toMatchObject({ status: 423, body: { error: 'locked' } });
    expect((await call('admin', 'PATCH', `/documents/${plan.id}`, { name: 'y.pdf' })).status).toBe(
      423,
    );
    expect((await call('admin', 'DELETE', `/documents/${plan.id}`)).status).toBe(423);
    // Başkası kilitleyemez; kilitleyenin yeniden kilitlemesi değişiklik yapmaz (idempotent, 1.8a)
    expect(
      (await call('admin', 'PUT', `/documents/${plan.id}/lock`, { locked: true })).status,
    ).toBe(423);
    const again = await call('editor', 'PUT', `/documents/${plan.id}/lock`, { locked: true });
    expect(again).toMatchObject({ status: 200, body: { lock: { at: lock.body.lock.at } } });
    expect(await db.auditLog.count({ where: { entityId: plan.id, action: 'document.lock' } })).toBe(
      1,
    );
    // Kilitleyen kendisi yükleyebilir
    expect((await upload('editor', folderA, 'plan.pdf')).status).toBe(201);
  });

  it('kilidi yalnızca kilitleyen veya Yönet açar', async () => {
    expect(
      (await call('uploader', 'PUT', `/documents/${plan.id}/lock`, { locked: false })).status,
    ).toBe(403);
    // Düzenle seviyesi başkasının kilidini açamaz
    await call('admin', 'PUT', `/documents/${mine.id}/lock`, { locked: true });
    expect(
      (await call('editor', 'PUT', `/documents/${mine.id}/lock`, { locked: false })).status,
    ).toBe(403);
    expect(
      (await call('admin', 'PUT', `/documents/${mine.id}/lock`, { locked: false })).status,
    ).toBe(200);
    const open = await call('admin', 'PUT', `/documents/${plan.id}/lock`, { locked: false });
    expect(open).toMatchObject({ status: 200, body: { lock: null } });
    // Kilitli olmayanın kilidi açılmaz: 409 (yetkisize yine 403)
    const notLocked = await call('admin', 'PUT', `/documents/${plan.id}/lock`, { locked: false });
    expect(notLocked).toMatchObject({ status: 409, body: { error: 'not_locked' } });
    expect(
      (await call('uploader', 'PUT', `/documents/${mine.id}/lock`, { locked: true })).status,
    ).toBe(403);
  });
});

describe('taşıma ve kopyalama', () => {
  it('taşıma kaynakta Düzenle, hedefte Yükle ister; aynı ad 409', async () => {
    expect(
      (await call('uploader', 'POST', `/documents/${mine.id}/move`, { targetFolderId: folderB }))
        .status,
    ).toBe(403);
    const moved = await call('editor', 'POST', `/documents/${plan.id}/move`, {
      targetFolderId: folderB,
    });
    expect(moved).toMatchObject({ status: 200, body: { folderId: folderB } });
    expect(await docNames(folderB)).toEqual(['plan.pdf']);
    await upload('editor', folderA, 'plan.pdf');
    const clash = await call('editor', 'POST', `/documents/${plan.id}/move`, {
      targetFolderId: folderA,
    });
    expect(clash.status).toBe(409);
  });

  it('kopya güncel sürümü hedefte v1 yapar, S3 nesnesini paylaşır; ikinci kopya v2 olur', async () => {
    expect(
      (await call('viewer', 'POST', `/documents/${plan.id}/copy`, { targetFolderId: folderA }))
        .status,
    ).toBe(403);
    // Kaynakta yalnızca görüntüleyen, hedefte yükleyebilse de kopyalayamaz (kopya = indirme)
    const viewerRoot = { principalType: 'member' as const, principalId: userId.viewer ?? '' };
    await db.folderPermission.updateMany({ where: viewerRoot, data: { level: 'view' } });
    await db.folderPermission.create({
      data: { ...viewerRoot, folderId: folderA, level: 'upload' },
    });
    try {
      const copy = await call('viewer', 'POST', `/documents/${plan.id}/copy`, {
        targetFolderId: folderA,
      });
      expect(copy.status).toBe(403);
    } finally {
      await db.folderPermission.deleteMany({ where: { ...viewerRoot, folderId: folderA } });
      await db.folderPermission.updateMany({ where: viewerRoot, data: { level: 'download' } });
    }
    expect(
      (await call('editor', 'POST', `/documents/${plan.id}/copy`, { targetFolderId: folderB }))
        .status,
    ).toBe(400);
    const c1 = await call('uploader', 'POST', `/documents/${mine.id}/copy`, {
      targetFolderId: folderB,
    });
    expect(c1).toMatchObject({
      status: 201,
      body: { folderId: folderB, name: 'Çizim Ö.pdf', versionCount: 1 },
    });
    const keys = await db.version.findMany({
      where: { documentId: { in: [mine.id, c1.body.id] } },
      select: { storageKey: true },
    });
    expect(new Set(keys.map((k) => k.storageKey)).size).toBe(1);
    const c2 = await call('uploader', 'POST', `/documents/${mine.id}/copy`, {
      targetFolderId: folderB,
    });
    expect(c2.body).toMatchObject({ id: c1.body.id, versionCount: 2 });
  });
});

describe('silme ve geri yükleme', () => {
  it('silinen dosya listede, aramada ve bağlantıda yok; "Silinenler"de görünür', async () => {
    expect((await call('uploader', 'DELETE', `/documents/${plan.id}`)).status).toBe(403);
    expect((await call('uploader', 'DELETE', `/documents/${mine.id}`)).status).toBe(204);
    expect(await docNames(folderA)).not.toContain('Çizim Ö.pdf');
    expect((await call('viewer', 'GET', `/documents/${mine.id}/versions`)).status).toBe(404);
    const found = await call('viewer', 'GET', `/projects/${project.id}/search?q=cizim`);
    expect(
      found.body.documents.map((d: { document: { id: string } }) => d.document.id),
    ).not.toContain(mine.id);
    const trash = await call('viewer', 'GET', `/folders/${folderA}/trash`);
    expect(trash.body.documents).toMatchObject([
      { id: mine.id, name: 'Çizim Ö.pdf', deletedBy: { id: userId.uploader } },
    ]);
  });

  it('geri yüklenir; aynı adla yükleme silinmiş dosyayı yeni sürümle geri getirir', async () => {
    expect((await call('viewer', 'POST', `/documents/${mine.id}/restore`)).status).toBe(403);
    expect((await call('uploader', 'POST', `/documents/${mine.id}/restore`)).status).toBe(200);
    expect(await docNames(folderA)).toContain('Çizim Ö.pdf');
    await call('uploader', 'DELETE', `/documents/${mine.id}`);
    const again = await upload('editor', folderA, 'Çizim Ö.pdf');
    expect(again.body).toMatchObject({ id: mine.id, versionCount: 2 });
    expect((await call('viewer', 'GET', `/folders/${folderA}/trash`)).body.documents).toEqual([]);
  });
});

describe('önceki sürümü güncel yap', () => {
  it('yeni sürüm eski nesneyi gösterir ve kaynağını taşır; güncel sürüm 400; İndir 403', async () => {
    const versions = (await call('viewer', 'GET', `/documents/${mine.id}/versions`)).body
      .versions as {
      id: string;
      number: number;
    }[];
    const v1 = versions.find((v) => v.number === 1);
    const v2 = versions.find((v) => v.number === 2);
    expect((await call('viewer', 'POST', `/versions/${v1?.id}/make-current`)).status).toBe(403);
    expect((await call('editor', 'POST', `/versions/${v2?.id}/make-current`)).body.error).toBe(
      'already_current',
    );
    const res = await call('editor', 'POST', `/versions/${v1?.id}/make-current`);
    expect(res).toMatchObject({
      status: 201,
      body: { versionCount: 3, latestVersion: { number: 3, restoredFromNumber: 1 } },
    });
    const [a, c] = await Promise.all(
      [v1?.id ?? '', res.body.latestVersion.id].map((id) =>
        db.version.findUniqueOrThrow({ where: { id }, select: { storageKey: true } }),
      ),
    );
    expect(c?.storageKey).toBe(a?.storageKey);
    // İndirilen içerik v1'inki
    const dl = await call('editor', 'GET', `/versions/${res.body.latestVersion.id}/download`);
    const dl1 = await call('editor', 'GET', `/versions/${v1?.id}/download`);
    expect(await (await fetch(dl.body.url)).text()).toBe(await (await fetch(dl1.body.url)).text());
  });

  it('hazır türev aynı anahtarla taşınır, hazır olmayan yeniden kuyruklanır', async () => {
    const ifc = (await upload('editor', folderA, `model-${run}.ifc`)).body as DocumentItem;
    await upload('editor', folderA, `model-${run}.ifc`);
    await db.derivative.updateMany({
      where: { versionId: ifc.latestVersion.id },
      data: { status: 'ready', storageKey: `derivatives/${ifc.latestVersion.id}/model.frag` },
    });
    const ready = await call('editor', 'POST', `/versions/${ifc.latestVersion.id}/make-current`);
    const d3 = await db.derivative.findFirstOrThrow({
      where: { versionId: ready.body.latestVersion.id },
    });
    expect(d3).toMatchObject({
      status: 'ready',
      storageKey: `derivatives/${ifc.latestVersion.id}/model.frag`,
    });

    const v2 = await db.version.findFirstOrThrow({ where: { documentId: ifc.id, number: 2 } });
    const pending = await call('editor', 'POST', `/versions/${v2.id}/make-current`);
    const id4 = pending.body.latestVersion.id as string;
    expect(pending.body.latestVersion.derivatives).toEqual([
      { kind: 'fragments', status: 'pending' },
    ]);
    expect(
      await convertQueue.getJob(convertJobId({ versionId: id4, kind: 'fragments' })),
    ).toBeDefined();
  });
});

describe('klasör işlemleri', () => {
  it('yeniden adlandırma Yönet ister; kök adlandırılamaz', async () => {
    expect((await call('editor', 'PATCH', `/folders/${folderA}`, { name: 'A2' })).status).toBe(403);
    expect((await call('admin', 'PATCH', `/folders/${folderA}`, { name: 'Mimari' })).status).toBe(
      204,
    );
    expect(
      (await call('admin', 'PATCH', `/folders/${project.rootFolderId}`, { name: 'X' })).body.error,
    ).toBe('root_folder');
    expect((await call('admin', 'PATCH', `/folders/${folderA}`, { name: 'B' })).status).toBe(409);
  });

  it('taşınır; kendi altına taşınamaz', async () => {
    expect(
      (await call('admin', 'POST', `/folders/${folderB}/move`, { targetFolderId: folderA })).status,
    ).toBe(204);
    const path = (await list('admin', folderB)).path.map((p: { name: string }) => p.name);
    expect(path.slice(1)).toEqual(['Mimari', 'B']);
    expect(
      (await call('admin', 'POST', `/folders/${folderA}/move`, { targetFolderId: folderB })).body
        .error,
    ).toBe('into_itself');
    expect(
      (
        await call('editor', 'POST', `/folders/${folderB}/move`, {
          targetFolderId: project.rootFolderId,
        })
      ).status,
    ).toBe(403);
  });

  it('silinen klasör ve içi görünmez; geri yüklenince döner; aynı adla klasör açılamaz', async () => {
    expect((await call('admin', 'DELETE', `/folders/${project.rootFolderId}`)).status).toBe(400);
    expect((await call('admin', 'DELETE', `/folders/${folderB}`)).status).toBe(204);
    expect((await call('viewer', 'GET', `/folders/${folderB}`)).status).toBe(404);
    expect((await call('viewer', 'GET', `/documents/${plan.id}/versions`)).status).toBe(404);
    const found = await call('viewer', 'GET', `/projects/${project.id}/search?q=plan`);
    expect(
      found.body.documents.map((d: { document: { id: string } }) => d.document.id),
    ).not.toContain(plan.id);
    expect((await list('viewer', folderA)).folders).toEqual([]);
    expect((await call('viewer', 'GET', `/folders/${folderA}/trash`)).body.folders).toMatchObject([
      { id: folderB, name: 'B', deletedBy: { id: userId.admin } },
    ]);
    const clash = await call('admin', 'POST', '/folders', { parentId: folderA, name: 'B' });
    expect(clash.status).toBe(409);
    expect(clash.body.message).toContain('in deleted items');

    expect((await call('editor', 'POST', `/folders/${folderB}/restore`)).status).toBe(403);
    expect((await call('admin', 'POST', `/folders/${folderB}/restore`)).status).toBe(204);
    expect((await call('viewer', 'GET', `/documents/${plan.id}/versions`)).status).toBe(200);
  });
});

describe('işlem kaydı', () => {
  it('tüm dosya ve klasör işlemleri kaydedilir', async () => {
    const actions = new Set(
      (
        await db.auditLog.findMany({ where: { projectId: project.id }, select: { action: true } })
      ).map((l) => l.action),
    );
    for (const a of [
      'document.rename',
      'document.move',
      'document.copy',
      'document.delete',
      'document.restore',
      'document.lock',
      'document.unlock',
      'version.restore',
      'folder.rename',
      'folder.move',
      'folder.delete',
      'folder.restore',
    ])
      expect(actions, a).toContain(a);
  });
});
