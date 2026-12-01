// Dosya yükleme, sürümleme ve indirme – gerçek PostgreSQL, SeaweedFS (S3) ve Redis ile.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
const MiB = 1024 * 1024;
const IFC = new URL('../../../samples/BULGARYBAR_2026-07-10.ifc', import.meta.url);

let keys: Awaited<ReturnType<typeof createTestKeys>>;
let app: ReturnType<typeof buildApp>;
let project: Project;
const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
const convertQueue = new Queue(QUEUES.convert, { connection: redis });

type Who = 'admin' | 'editor' | 'viewer' | 'outsider';
const userId: Partial<Record<Who, string>> = {};

async function call(who: Who, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) {
  const token = await keys.sign({
    sub: `up-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    email: `${who}-${run}@up.test`,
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

/** Tarayıcının yapacağını yapar: oturum aç, parça URL'lerini al, S3'e PUT et. Tamamlamadan döner. */
async function startAndPut(
  who: Who,
  folderId: string,
  fileName: string,
  data: Buffer,
  declaredSize = data.length,
) {
  const start = await call(who, 'POST', `/folders/${folderId}/uploads`, {
    fileName,
    sizeBytes: declaredSize,
    contentType: 'application/octet-stream',
  });
  if (start.status !== 201) return { start, parts: [] };
  const { uploadId, partSize, partCount } = start.body;
  const urls = await call(who, 'POST', `/uploads/${uploadId}/parts`, {
    partNumbers: Array.from({ length: partCount }, (_, i) => i + 1),
  });
  const parts = [];
  for (const { partNumber, url } of urls.body.parts as { partNumber: number; url: string }[]) {
    const chunk = data.subarray((partNumber - 1) * partSize, partNumber * partSize);
    const res = await fetch(url, { method: 'PUT', body: chunk });
    expect(res.status).toBe(200);
    parts.push({ partNumber, etag: res.headers.get('etag') ?? '' });
  }
  return { start, parts, uploadId: uploadId as string };
}

async function upload(who: Who, folderId: string, fileName: string, data: Buffer) {
  const s = await startAndPut(who, folderId, fileName, data);
  if (s.start.status !== 201) return s.start;
  return call(who, 'POST', `/uploads/${s.uploadId}/complete`, { parts: s.parts });
}

const sha = (b: Buffer | ArrayBuffer) =>
  createHash('sha256')
    .update(Buffer.from(b as ArrayBuffer))
    .digest('hex');

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'editor', 'viewer', 'outsider'] as const) {
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  }
  project = (await call('admin', 'POST', '/projects', { name: 'Yükleme testi', code: `UP-${run}` }))
    .body;
  await call('admin', 'POST', `/projects/${project.id}/members`, {
    email: `editor-${run}@up.test`,
    rootLevel: 'edit',
  });
  await call('admin', 'POST', `/projects/${project.id}/members`, {
    email: `viewer-${run}@up.test`,
    rootLevel: 'download',
  });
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

describe('yükleme yetkisi', () => {
  it('görüntüleyici yükleyemez (403), üye olmayan klasörü göremez (404)', async () => {
    const body = { fileName: 'a.pdf', sizeBytes: 10 };
    expect(
      (await call('viewer', 'POST', `/folders/${project.rootFolderId}/uploads`, body)).status,
    ).toBe(403);
    expect(
      (await call('outsider', 'POST', `/folders/${project.rootFolderId}/uploads`, body)).status,
    ).toBe(404);
  });

  it('geçersiz ad ve 20 GB üstü reddedilir', async () => {
    const bad = await call('editor', 'POST', `/folders/${project.rootFolderId}/uploads`, {
      fileName: 'a/b.pdf',
      sizeBytes: 10,
    });
    expect(bad.status).toBe(400);
    const big = await call('editor', 'POST', `/folders/${project.rootFolderId}/uploads`, {
      fileName: 'x.ifc',
      sizeBytes: 21 * 1024 * 1024 * MiB,
    });
    expect(big.body.message).toMatch(/20 GB/);
  });
});

describe('yükleme ve sürümleme', () => {
  let doc: DocumentItem;

  it('gerçek IFC yüklenir: sürüm 1, Fragments türevi bekliyor, dönüştürme işi kuyrukta', async () => {
    const res = await upload('editor', project.rootFolderId, 'BULGARYBAR.ifc', readFileSync(IFC));
    expect(res.status).toBe(201);
    doc = res.body;
    expect(doc).toMatchObject({
      name: 'BULGARYBAR.ifc',
      versionCount: 1,
      latestVersion: { number: 1, derivatives: [{ kind: 'fragments', status: 'pending' }] },
    });
    expect(doc.latestVersion.uploadedBy.id).toBe(userId.editor);

    const job = await convertQueue.getJob(
      convertJobId({ versionId: doc.latestVersion.id, kind: 'fragments' }),
    );
    expect(job?.data).toEqual({ versionId: doc.latestVersion.id, kind: 'fragments' });
  });

  it('türev hazır olana kadar 409, hazır olunca indirilebilir; üye olmayana 404', async () => {
    const v = doc.latestVersion.id;
    const pending = await call('viewer', 'GET', `/versions/${v}/derivatives/fragments`);
    expect(pending).toMatchObject({ status: 409, body: { error: 'derivative_pending' } });
    expect((await call('viewer', 'GET', `/versions/${v}/derivatives/gltf`)).status).toBe(404);
    expect((await call('outsider', 'GET', `/versions/${v}/derivatives/fragments`)).status).toBe(
      404,
    );

    // Worker'ın yapacağını taklit et: çıktıyı yaz, türevi hazır işaretle
    const key = `derivatives/${v}/model.frag`;
    await infra.deps.derivatives.delete(key).catch(() => undefined);
    const s3 = infra.s3;
    const { PutObjectCommand } = await import('@aws-sdk/client-s3');
    await s3.send(
      new PutObjectCommand({ Bucket: config.S3_BUCKET_DERIVATIVES, Key: key, Body: 'FRAG' }),
    );
    await db.derivative.update({
      where: { versionId_kind: { versionId: v, kind: 'fragments' } },
      data: { status: 'ready', storageKey: key },
    });

    const ready = await call('viewer', 'GET', `/versions/${v}/derivatives/fragments`);
    expect(ready.status).toBe(200);
    expect(await (await fetch(ready.body.url)).text()).toBe('FRAG');
    await infra.deps.derivatives.delete(key);
  });

  it('aynı adla yükleme yeni sürüm oluşturur; klasör son sürümü gösterir', async () => {
    const res = await upload(
      'editor',
      project.rootFolderId,
      'BULGARYBAR.ifc',
      Buffer.from('ISO-10303-21; rev 2'),
    );
    expect(res.body).toMatchObject({ id: doc.id, versionCount: 2, latestVersion: { number: 2 } });
    const folder = await call('viewer', 'GET', `/folders/${project.rootFolderId}`);
    const listed = (folder.body.documents as DocumentItem[]).find((d) => d.id === doc.id);
    expect(listed?.latestVersion.number).toBe(2);

    const history = await call('viewer', 'GET', `/documents/${doc.id}/versions`);
    expect(history.body.versions.map((v: { number: number }) => v.number)).toEqual([2, 1]);
  });

  it('çok parçalı (17 MiB, 2 parça) yükleme bayt bayt aynı indirilir', async () => {
    const data = randomBytes(17 * MiB);
    const res = await upload('editor', project.rootFolderId, 'büyük.bin', data);
    expect(res.status).toBe(201);
    const dl = await call('viewer', 'GET', `/versions/${res.body.latestVersion.id}/download`);
    const file = await fetch(dl.body.url);
    expect(sha(await file.arrayBuffer())).toBe(sha(data));
  });

  it('Türkçe adlı PDF: türev yok, indirme başlığı UTF-8 ad taşır', async () => {
    const res = await upload(
      'editor',
      project.rootFolderId,
      'Zemin Kat Planı.pdf',
      Buffer.from('%PDF-1.7 test'),
    );
    expect(res.body.latestVersion.derivatives).toEqual([]);
    const dl = await call('editor', 'GET', `/versions/${res.body.latestVersion.id}/download`);
    const file = await fetch(dl.body.url);
    expect(file.headers.get('content-disposition')).toContain(
      "filename*=UTF-8''Zemin%20Kat%20Plan%C4%B1.pdf",
    );
  });

  it('görüntüleme adresi ek başlığı olmadan döner ve "görüntüleme" olarak kaydedilir', async () => {
    const res = await call('viewer', 'GET', `/versions/${doc.latestVersion.id}/view-url`);
    expect(res.status).toBe(200);
    const file = await fetch(res.body.url);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-disposition')).toBeNull();
    const log = await db.auditLog.findFirst({
      where: {
        action: 'version.view',
        actorId: userId.viewer ?? '',
        entityId: doc.latestVersion.id,
      },
    });
    expect(log).not.toBeNull();
    expect(
      (await call('outsider', 'GET', `/versions/${doc.latestVersion.id}/view-url`)).status,
    ).toBe(404);
  });

  it('indirme işlem kaydına yazılır; üye olmayan indiremez', async () => {
    await call('viewer', 'GET', `/versions/${doc.latestVersion.id}/download`);
    const log = await db.auditLog.findFirst({
      where: {
        action: 'version.download',
        actorId: userId.viewer ?? '',
        entityId: doc.latestVersion.id,
      },
    });
    expect(log).not.toBeNull();
    expect(
      (await call('outsider', 'GET', `/versions/${doc.latestVersion.id}/download`)).status,
    ).toBe(404);
  });

  it('"Yalnızca görüntüle" seviyesi görüntüler ama indiremez (ADR 0010)', async () => {
    const where = { principalType: 'member' as const, principalId: userId.viewer ?? '' };
    await db.folderPermission.updateMany({ where, data: { level: 'view' } });
    try {
      const v = doc.latestVersion.id;
      expect((await call('viewer', 'GET', `/versions/${v}/view-url`)).status).toBe(200);
      expect((await call('viewer', 'GET', `/versions/${v}/download`)).status).toBe(403);
    } finally {
      await db.folderPermission.updateMany({ where, data: { level: 'download' } });
    }
  });

  it('eşzamanlı iki yükleme aynı yeni adı kullanırsa sürüm 1 ve 2 olur', async () => {
    const [a, b] = await Promise.all([
      startAndPut('editor', project.rootFolderId, 'eşzamanlı.pdf', Buffer.from('a')),
      startAndPut('editor', project.rootFolderId, 'eşzamanlı.pdf', Buffer.from('b')),
    ]);
    const results = await Promise.all([
      call('editor', 'POST', `/uploads/${a.uploadId}/complete`, { parts: a.parts }),
      call('editor', 'POST', `/uploads/${b.uploadId}/complete`, { parts: b.parts }),
    ]);
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(results.map((r) => r.body.latestVersion.number).sort()).toEqual([1, 2]);
    expect(results[0]?.body.id).toBe(results[1]?.body.id);
  });
});

describe('yükleme hataları', () => {
  it('beyan edilenden farklı boyut reddedilir ve nesne silinir', async () => {
    const s = await startAndPut(
      'editor',
      project.rootFolderId,
      'eksik.pdf',
      Buffer.from('12345'),
      100,
    );
    const res = await call('editor', 'POST', `/uploads/${s.uploadId}/complete`, { parts: s.parts });
    expect(res).toMatchObject({ status: 400, body: { error: 'size_mismatch' } });
    const up = await db.upload.findUniqueOrThrow({ where: { id: s.uploadId ?? '' } });
    expect(up.status).toBe('aborted');
    expect(await infra.deps.storage.size(up.storageKey)).toBeNull();
  });

  it('başkasının yüklemesine parça istenemez ve tamamlanamaz (404)', async () => {
    const s = await startAndPut('editor', project.rootFolderId, 'benim.pdf', Buffer.from('x'));
    expect(
      (await call('admin', 'POST', `/uploads/${s.uploadId}/parts`, { partNumbers: [1] })).status,
    ).toBe(404);
    expect(
      (await call('admin', 'POST', `/uploads/${s.uploadId}/complete`, { parts: s.parts })).status,
    ).toBe(404);
  });

  it('parça sayısını aşan numara reddedilir', async () => {
    const s = await call('editor', 'POST', `/folders/${project.rootFolderId}/uploads`, {
      fileName: 'k.pdf',
      sizeBytes: 10,
    });
    const res = await call('editor', 'POST', `/uploads/${s.body.uploadId}/parts`, {
      partNumbers: [2],
    });
    expect(res.status).toBe(400);
  });

  it('iptal edilen yükleme tamamlanamaz', async () => {
    const s = await startAndPut('editor', project.rootFolderId, 'iptal.pdf', Buffer.from('x'));
    expect((await call('editor', 'DELETE', `/uploads/${s.uploadId}`)).status).toBe(204);
    expect(
      (await call('editor', 'POST', `/uploads/${s.uploadId}/complete`, { parts: s.parts })).status,
    ).toBe(409);
  });

  it('yükleme sürerken projeden çıkarılan kullanıcı tamamlayamaz', async () => {
    const s = await startAndPut('editor', project.rootFolderId, 'yetkisiz.pdf', Buffer.from('x'));
    await call('admin', 'DELETE', `/projects/${project.id}/members/${userId.editor}`);
    const res = await call('editor', 'POST', `/uploads/${s.uploadId}/complete`, { parts: s.parts });
    expect(res.status).toBe(404);
    expect(
      await db.document.count({ where: { folderId: project.rootFolderId, name: 'yetkisiz.pdf' } }),
    ).toBe(0);
  });
});
