// Klasör aboneliği ve dosya etkinlikleri (dilim 2.10b, ADR 0021) – gerçek PostgreSQL, S3 ve Redis.
import { randomUUID } from 'node:crypto';
import {
  emailJobId,
  FILE_EMAIL_DELAY_MS,
  QUEUES,
  type DocumentItem,
  type FileActivityList,
  type FileNotificationData,
  type Project,
} from '@cde/shared';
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
const emailQueue = new Queue(QUEUES.email, { connection: redis });
let keys: Awaited<ReturnType<typeof createTestKeys>>;
let app: ReturnType<typeof buildApp>;

type Who = 'admin' | 'ali' | 'veli' | 'can' | 'deniz' | 'bora';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function call(who: Who, method: Method, url: string, payload?: object) {
  const token = await keys.sign({
    sub: `fs-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: `${who}-${run}@fs.test`,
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
async function upload(who: Who, folderId: string, fileName: string): Promise<DocumentItem> {
  const data = Buffer.from(`%PDF-1.4 ${randomUUID()}`);
  const start = await call(who, 'POST', `/folders/${folderId}/uploads`, {
    fileName,
    sizeBytes: data.length,
  });
  const parts = await call(who, 'POST', `/uploads/${start.body.uploadId}/parts`, {
    partNumbers: [1],
  });
  const put = await fetch(parts.body.parts[0].url, { method: 'PUT', body: data });
  const done = await call(who, 'POST', `/uploads/${start.body.uploadId}/complete`, {
    parts: [{ partNumber: 1, etag: put.headers.get('etag') ?? '' }],
  });
  expect(done.status).toBe(201);
  return done.body;
}

let project: Project;
let paftalar = '';
let alt = '';
let arsiv = '';
let gizli = '';
const level = (folderId: string, who: Who, lvl: string) =>
  call('admin', 'PUT', `/folders/${folderId}/permissions`, {
    principalType: 'member',
    principalId: id(who),
    level: lvl,
  });
/** Kişinin bu projedeki dosya bildirimleri (eskiden yeniye) */
const notes = async (who: Who) =>
  (
    await db.notification.findMany({
      where: { userId: id(who), projectId: project.id, kind: 'file.added' },
      orderBy: { createdAt: 'asc' },
    })
  ).map((n) => ({ ...n, data: n.data as FileNotificationData }));

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'ali', 'veli', 'can', 'deniz', 'bora'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Abonelik', code: `FS-${run}` }))
    .body;
  for (const who of ['ali', 'veli', 'can', 'deniz', 'bora'] as const)
    await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `${who}-${run}@fs.test`,
    });
  const folder = async (parentId: string, name: string) =>
    (await call('admin', 'POST', '/folders', { parentId, name })).body.id as string;
  paftalar = await folder(project.rootFolderId, 'Paftalar');
  alt = await folder(paftalar, 'Alt');
  arsiv = await folder(project.rootFolderId, 'Arşiv');
  gizli = await folder(project.rootFolderId, 'Gizli');
  await level(paftalar, 'ali', 'edit');
  await level(arsiv, 'ali', 'edit');
  await level(paftalar, 'veli', 'upload');
  await level(paftalar, 'can', 'view');
  await level(paftalar, 'deniz', 'view');
});

afterAll(async () => {
  const ids = Object.values(userId);
  const all = await db.notification.findMany({
    where: { userId: { in: ids } },
    select: { id: true },
  });
  for (const n of all)
    await emailQueue.remove(emailJobId({ notificationId: n.id })).catch(() => undefined);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await emailQueue.close();
  await redis.quit();
  await app.close();
  await infra.close();
});

describe('klasör aboneliği', () => {
  it('Görüntüle seviyesi abone olur; alt klasör üstteki aboneliği gösterir; bırakılır', async () => {
    const url = `/folders/${paftalar}/subscription`;
    expect((await call('deniz', 'GET', url)).body).toEqual({ own: null, inheritedFrom: null });
    // Klasörü görmeyen abone olamaz, aboneliğini de okuyamaz (varlığı sızmaz)
    expect((await call('bora', 'PUT', url, { includeSubfolders: false })).status).toBe(404);
    expect((await call('bora', 'GET', url)).status).toBe(404);

    const put = await call('can', 'PUT', url, { includeSubfolders: true });
    expect(put.status).toBe(200);
    expect(put.body).toEqual({ own: { includeSubfolders: true }, inheritedFrom: null });
    expect((await call('can', 'GET', `/folders/${alt}/subscription`)).body).toEqual({
      own: null,
      inheritedFrom: { id: paftalar, name: 'Paftalar' },
    });
    expect((await call('deniz', 'PUT', url, { includeSubfolders: false })).body.own).toEqual({
      includeSubfolders: false,
    });
    // Yalnızca bu klasöre abonelik alt klasöre geçmez
    expect((await call('deniz', 'GET', `/folders/${alt}/subscription`)).body.inheritedFrom).toBe(
      null,
    );

    await call('veli', 'PUT', url, { includeSubfolders: false });
    expect((await call('veli', 'DELETE', url)).status).toBe(204);
    expect((await call('veli', 'DELETE', url)).status).toBe(404);
    expect((await call('veli', 'GET', url)).body.own).toBe(null);
    const logged = await db.auditLog.findMany({
      where: { actorId: id('veli'), entityId: paftalar },
      orderBy: { createdAt: 'asc' },
    });
    expect(logged.map((l) => l.action)).toEqual(['folder.subscribe', 'folder.unsubscribe']);
  });
});

describe('abonelik bildirimleri', () => {
  let a: DocumentItem;

  it('yüklemede klasöre ve alt klasörleriyle üst klasöre abone olanlar bildirim alır', async () => {
    // Yükleyen kendisi de abone: kendine bildirim almaz
    await call('ali', 'PUT', `/folders/${paftalar}/subscription`, { includeSubfolders: true });
    a = await upload('ali', paftalar, 'A.pdf');
    const [can] = await notes('can');
    const [deniz] = await notes('deniz');
    expect(can?.data).toMatchObject({
      actorId: id('ali'),
      folderId: paftalar,
      folderName: 'Paftalar',
      count: 1,
      files: [{ documentId: a.id, name: 'A.pdf', versionNumber: 1 }],
    });
    expect(can?.emailPending).toBe(true);
    expect(deniz?.data.count).toBe(1);
    // İşlemi yapan kendine bildirim almaz
    expect(await notes('ali')).toEqual([]);
    // E-posta işi gecikmeli kuyruklanır (birleştirme penceresi)
    const job = await emailQueue.getJob(emailJobId({ notificationId: can?.id ?? '' }));
    expect(job?.opts.delay).toBe(FILE_EMAIL_DELAY_MS);

    // Alt klasör: yalnızca "alt klasörleriyle" abone olan
    await upload('ali', alt, 'Alt.pdf');
    expect((await notes('can')).at(-1)?.data).toMatchObject({ folderId: alt, folderName: 'Alt' });
    expect(await notes('deniz')).toHaveLength(1);
  });

  it('aynı kişinin aynı klasöre kısa sürede yüklediği dosyalar tek bildirimde birleşir', async () => {
    await upload('ali', paftalar, 'B.pdf');
    await upload('ali', paftalar, 'A.pdf'); // yeni sürüm
    const deniz = await notes('deniz');
    expect(deniz).toHaveLength(1);
    expect(deniz[0]?.data.count).toBe(3);
    expect(deniz[0]?.data.files.map((f) => [f.name, f.versionNumber])).toEqual([
      ['A.pdf', 1],
      ['B.pdf', 1],
      ['A.pdf', 2],
    ]);
    // Başka kişinin yüklemesi ayrı bildirim
    await upload('veli', paftalar, 'V.pdf');
    expect((await notes('deniz')).map((n) => n.data.actorId)).toEqual([id('ali'), id('veli')]);
    // Okunan bildirime eklenmez
    const first = (await notes('deniz'))[0];
    await call('deniz', 'POST', `/notifications/${first?.id}/read`);
    await upload('ali', paftalar, 'C.pdf');
    expect((await notes('deniz')).map((n) => n.data.count)).toEqual([3, 1, 1]);
  });

  it('yetkisi kalkan aboneye ve görmediği klasöre bildirim gitmez', async () => {
    await level(paftalar, 'deniz', 'none');
    await upload('ali', paftalar, 'D.pdf');
    expect(await notes('deniz')).toHaveLength(3);
    // Abone olduktan sonra yetkisi kalkan (bora Arşiv'e abone olamaz: 404) — doğrudan satırla
    await db.folderSubscription.create({
      data: { folderId: arsiv, userId: id('bora'), includeSubfolders: true },
    });
    expect(
      (await call('admin', 'PUT', `/folders/${arsiv}/subscription`, { includeSubfolders: true }))
        .status,
    ).toBe(200);
  });

  it('kopyalamada hedef klasöre abone olan bildirim alır', async () => {
    const before = (await notes('admin')).length;
    const copied = await call('ali', 'POST', `/documents/${a.id}/copy`, {
      targetFolderId: arsiv,
    });
    expect(copied.status).toBe(201);
    const admin = await notes('admin');
    expect(admin).toHaveLength(before + 1);
    expect(admin.at(-1)?.data).toMatchObject({
      folderId: arsiv,
      files: [{ documentId: copied.body.id, name: 'A.pdf', versionNumber: 1 }],
    });
    // bora Arşiv'e abone ama göremez
    expect(await notes('bora')).toEqual([]);
  });
});

describe('dosya etkinlikleri', () => {
  it('Düzenle seviyesi dosyanın etkinliklerini yeniden eskiye görür', async () => {
    const doc = await upload('ali', paftalar, 'E.pdf');
    const v1 = doc.latestVersion.id;
    await upload('ali', paftalar, 'E.pdf');
    await call('ali', 'PATCH', `/documents/${doc.id}`, { name: 'E2.pdf' });
    await call('ali', 'POST', `/documents/${doc.id}/move`, { targetFolderId: arsiv });
    await call('ali', 'GET', `/versions/${v1}/download`);
    await call('ali', 'PUT', `/documents/${doc.id}/lock`, { locked: true });
    await call('ali', 'PUT', `/documents/${doc.id}/lock`, { locked: false });

    const res = await call('ali', 'GET', `/documents/${doc.id}/activities`);
    expect(res.status).toBe(200);
    const list = res.body as FileActivityList;
    expect(list.truncated).toBe(false);
    expect(list.items.map((i) => [i.action, i.versionNumber])).toEqual([
      ['document.unlock', null],
      ['document.lock', null],
      ['version.download', 1],
      ['document.move', null],
      ['document.rename', null],
      ['version.create', 2],
      ['version.create', 1],
    ]);
    const byAction = (action: string) => list.items.find((i) => i.action === action);
    expect(byAction('document.rename')).toMatchObject({ from: 'E.pdf', to: 'E2.pdf' });
    expect(byAction('document.move')).toMatchObject({ from: 'Paftalar', to: 'Arşiv' });
    expect(list.items[0]?.actor).toEqual({ id: id('ali'), name: `ali ${run}` });

    // Görüntüle/Yükle seviyesi 403, görmeyen 404
    await level(arsiv, 'veli', 'upload');
    expect((await call('veli', 'GET', `/documents/${doc.id}/activities`)).status).toBe(403);
    expect((await call('bora', 'GET', `/documents/${doc.id}/activities`)).status).toBe(404);
  });

  it('görmediği klasörün adı verilmez; başka dosyanın kayıtları karışmaz', async () => {
    const doc = await upload('admin', gizli, 'G.pdf');
    await upload('admin', gizli, 'Diger.pdf');
    await call('admin', 'POST', `/documents/${doc.id}/move`, { targetFolderId: paftalar });
    const list = (await call('ali', 'GET', `/documents/${doc.id}/activities`))
      .body as FileActivityList;
    expect(list.items.map((i) => i.action)).toEqual(['document.move', 'version.create']);
    expect(list.items[0]).toMatchObject({ from: null, to: 'Paftalar' });
  });
});
