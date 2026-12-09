// Faz 1 sonu güvenlik gözden geçirmesi (dilim 1.8a) bulgularının testleri – gerçek PostgreSQL ve S3.
import { randomUUID } from 'node:crypto';
import { type DocumentItem, type Project } from '@cde/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createInfraDeps } from './infra/deps.js';
import { AUDIENCE, createTestKeys, ISSUER } from './test/helpers.js';

const config = loadConfig();
const infra = createInfraDeps(config);
const db = infra.prisma;
const run = randomUUID().slice(0, 8);
let keys: Awaited<ReturnType<typeof createTestKeys>>;
let app: ReturnType<typeof buildApp>;

type Who = 'admin' | 'editor' | 'uploader' | 'deep' | 'twin1' | 'twin2' | 'unverified';
const userId: Partial<Record<Who, string>> = {};
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const emailOf = (who: Who) =>
  who === 'twin1' || who === 'twin2' ? `twin-${run}@sec.test` : `${who}-${run}@sec.test`;

async function call(who: Who, method: Method, url: string, payload?: object) {
  const token = await keys.sign({
    sub: `sec-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    email: emailOf(who),
    email_verified: who !== 'unverified',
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
let folderA: string; // deep için yalnızca yolda (seviye none)
let sub: string; // A/Alt: deep'e "Yalnızca görüntüle"
let folderB: string;
let hiddenDoc: DocumentItem; // A'da
let visiblePdf: DocumentItem; // A/Alt'ta

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'editor', 'uploader', 'deep', 'unverified'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Güvenlik', code: `SEC-${run}` }))
    .body;
  for (const [who, rootLevel] of [
    ['editor', 'edit'],
    ['uploader', 'upload'],
  ] as const)
    await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: emailOf(who),
      rootLevel,
    });
  await call('admin', 'POST', `/projects/${project.id}/members`, { email: emailOf('deep') });
  folderA = (await call('admin', 'POST', '/folders', { parentId: project.rootFolderId, name: 'A' }))
    .body.id;
  folderB = (await call('admin', 'POST', '/folders', { parentId: project.rootFolderId, name: 'B' }))
    .body.id;
  sub = (await call('admin', 'POST', '/folders', { parentId: folderA, name: 'Alt' })).body.id;
  await call('admin', 'PUT', `/folders/${sub}/permissions`, {
    principalType: 'member',
    principalId: userId.deep,
    level: 'view',
  });
  hiddenDoc = (await upload('admin', folderA, 'gizli.pdf')).body;
  visiblePdf = (await upload('admin', sub, 'acik.pdf')).body;
});

afterAll(async () => {
  const ids = Object.values(userId);
  const versions = await db.version.findMany({
    where: { document: { projectId: project.id } },
    select: { storageKey: true },
  });
  for (const v of versions) await infra.deps.storage.delete(v.storageKey).catch(() => undefined);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await infra.close();
});

describe('görünmeyen dosya 404 (ADR 0010; bulgu 4)', () => {
  it('yalnızca yolda kalan klasördeki dosyanın sürüm uç noktaları 404 döner', async () => {
    // deep klasörü görür (yol) ama içeriğini görmez
    const folder = await call('deep', 'GET', `/folders/${folderA}`);
    expect(folder.status).toBe(200);
    expect(folder.body.documents).toEqual([]);
    const v = hiddenDoc.latestVersion.id;
    for (const url of [
      `/documents/${hiddenDoc.id}/versions`,
      `/versions/${v}/download`,
      `/versions/${v}/view-url`,
      `/versions/${v}/derivatives/fragments`,
    ])
      expect((await call('deep', 'GET', url)).status, url).toBe(404);
    expect(
      (await call('deep', 'PATCH', `/documents/${hiddenDoc.id}`, { name: 'x.pdf' })).status,
    ).toBe(404);
  });

  it('görünen dosyada seviye yetmezse 403 (Yalnızca görüntüle indiremez)', async () => {
    const v = visiblePdf.latestVersion.id;
    expect((await call('deep', 'GET', `/versions/${v}/view-url`)).status).toBe(200);
    expect((await call('deep', 'GET', `/versions/${v}/download`)).status).toBe(403);
  });
});

describe('silinmiş dosyayı geri getirme (ADR 0011 daraltıldı; bulgu 5)', () => {
  it('Oluştur + Yükle başkasının silinmiş dosyasını aynı adla yükleyerek geri getiremez (409)', async () => {
    const theirs = (await upload('editor', folderB, 'rapor.pdf')).body as DocumentItem;
    expect((await call('editor', 'DELETE', `/documents/${theirs.id}`)).status).toBe(204);
    const res = await call('uploader', 'POST', `/folders/${folderB}/uploads`, {
      fileName: 'rapor.pdf',
      sizeBytes: 3,
    });
    expect(res).toMatchObject({ status: 409, body: { error: 'conflict' } });
    expect(res.body.message).toContain('in deleted items');
    // Düzenle seviyesi getirebilir (silinmişi geri yükleyebildiği için)
    const back = await upload('editor', folderB, 'rapor.pdf');
    expect(back).toMatchObject({ status: 201, body: { id: theirs.id, versionCount: 2 } });
  });

  it('kendi silinmiş dosyasını yükleyerek geri getirebilir', async () => {
    const own = (await upload('uploader', folderB, 'benim.pdf')).body as DocumentItem;
    expect((await call('uploader', 'DELETE', `/documents/${own.id}`)).status).toBe(204);
    const back = await upload('uploader', folderB, 'benim.pdf');
    expect(back).toMatchObject({ status: 201, body: { id: own.id, versionCount: 2 } });
  });

  it('kopyalamayla da başkasının silinmiş dosyası geri getirilemez', async () => {
    const theirs = (await upload('editor', folderB, 'çizim.pdf')).body as DocumentItem;
    await call('editor', 'DELETE', `/documents/${theirs.id}`);
    const source = (await upload('uploader', project.rootFolderId, 'çizim.pdf')).body;
    const copy = await call('uploader', 'POST', `/documents/${source.id}/copy`, {
      targetFolderId: folderB,
    });
    expect(copy.status).toBe(409);
    const row = await db.document.findUniqueOrThrow({ where: { id: theirs.id } });
    expect(row.deletedAt).not.toBeNull();
    // Düzenle seviyesi kopyayla getirebilir
    expect(
      (await call('editor', 'POST', `/documents/${source.id}/copy`, { targetFolderId: folderB }))
        .status,
    ).toBe(201);
  });
});

describe('üye ekleme yalnızca doğrulanmış e-postayla (bulgu 3)', () => {
  it('doğrulanmamış e-postalı kullanıcı eklenemez', async () => {
    const res = await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: emailOf('unverified'),
    });
    expect(res).toMatchObject({ status: 404, body: { error: 'user_not_found' } });
  });

  it('aynı doğrulanmış e-postada iki kullanıcı varsa ekleme reddedilir', async () => {
    userId.twin1 = (await call('twin1', 'GET', '/me')).body.id;
    userId.twin2 = (await call('twin2', 'GET', '/me')).body.id;
    const res = await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: emailOf('twin1').toUpperCase(),
    });
    expect(res).toMatchObject({ status: 409, body: { error: 'ambiguous_email' } });
  });
});

describe('eşzamanlı değişiklik (bulgu 10)', () => {
  it('aynı anda iki kişi kilitlerse yalnızca biri kazanır', async () => {
    for (let i = 0; i < 5; i++) {
      const doc = (await upload('editor', folderB, `yaris-${i}.pdf`)).body as DocumentItem;
      const results = await Promise.all([
        call('editor', 'PUT', `/documents/${doc.id}/lock`, { locked: true }),
        call('admin', 'PUT', `/documents/${doc.id}/lock`, { locked: true }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 423]);
    }
  });

  it('kilitlenen dosya aynı anda başkasınca silinemez', async () => {
    for (let i = 0; i < 5; i++) {
      const doc = (await upload('uploader', folderB, `sil-${i}.pdf`)).body as DocumentItem;
      const [lock, del] = await Promise.all([
        call('editor', 'PUT', `/documents/${doc.id}/lock`, { locked: true }),
        call('uploader', 'DELETE', `/documents/${doc.id}`),
      ]);
      const row = await db.document.findUniqueOrThrow({ where: { id: doc.id } });
      // Ya kilit kazandı ve silme 423 aldı, ya da silme önce oldu ve kilit 409 aldı
      if (lock.status === 200) {
        expect(del.status).toBe(423);
        expect(row.deletedAt).toBeNull();
      } else {
        expect(del.status).toBe(204);
        expect(row.lockedById).toBeNull();
      }
    }
  });
});

describe('girdi doğrulama (bulgu 11, 13)', () => {
  it('klasör adında kontrol karakteri ve "." / ".." reddedilir', async () => {
    for (const name of ['a\u0000b', 'satır\nsonu', '.', '..'])
      expect(
        (await call('admin', 'POST', '/folders', { parentId: folderB, name })).status,
        JSON.stringify(name),
      ).toBe(400);
  });

  it('klasör yüklemede toplam klasör sayısı 2000 ile sınırlı (ara klasörler dahil)', async () => {
    const paths = Array.from({ length: 100 }, (_, i) =>
      Array.from({ length: 30 }, (_, d) => `k${i}-${d}`),
    );
    const res = await call('admin', 'POST', `/folders/${folderB}/tree`, { paths });
    expect(res.status).toBe(400);
    expect(await db.folder.count({ where: { parentId: folderB, name: 'k0-0' } })).toBe(0);
  });
});
