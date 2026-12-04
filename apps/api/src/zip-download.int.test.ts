// Toplu indirme (ZIP) – dilim 2.10c, ADR 0022 – gerçek PostgreSQL ve S3 ile.
import { randomUUID } from 'node:crypto';
import type { DocumentItem, Project, ZipDownloadTicket } from '@cde/shared';
import { strFromU8, unzipSync } from 'fflate';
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

type Who = 'admin' | 'ali' | 'bora';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function call(who: Who, method: Method, url: string, payload?: object) {
  const token = await keys.sign({
    sub: `zd-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: `${who}-${run}@zd.test`,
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
async function upload(folderId: string, fileName: string, text: string): Promise<DocumentItem> {
  const data = Buffer.from(text);
  const start = await call('admin', 'POST', `/folders/${folderId}/uploads`, {
    fileName,
    sizeBytes: data.length,
  });
  const parts = await call('admin', 'POST', `/uploads/${start.body.uploadId}/parts`, {
    partNumbers: [1],
  });
  const put = await fetch(parts.body.parts[0].url, { method: 'PUT', body: data });
  const done = await call('admin', 'POST', `/uploads/${start.body.uploadId}/complete`, {
    parts: [{ partNumber: 1, etag: put.headers.get('etag') ?? '' }],
  });
  expect(done.status).toBe(201);
  return done.body;
}
/** Bileti kimliksiz açar (tarayıcı gezinmesi gibi) */
async function fetchZip(ticket: ZipDownloadTicket) {
  const res = await app.inject({ method: 'GET', url: ticket.path });
  if (res.statusCode !== 200) return { status: res.statusCode, files: {}, headers: res.headers };
  const files = Object.fromEntries(
    Object.entries(unzipSync(new Uint8Array(res.rawPayload))).map(([k, v]) => [k, strFromU8(v)]),
  );
  return { status: res.statusCode, files, headers: res.headers };
}
const zip = (who: Who, body: object) =>
  call(who, 'POST', `/projects/${project.id}/zip-downloads`, body);

let project: Project;
let paftalar = '';
let alt = '';
let gizli = '';
let bakis = '';
let a: DocumentItem;
let b: DocumentItem;
let g: DocumentItem;
let ic: DocumentItem;
let bk: DocumentItem;
const level = (folderId: string, who: Who, lvl: string) =>
  call('admin', 'PUT', `/folders/${folderId}/permissions`, {
    principalType: 'member',
    principalId: id(who),
    level: lvl,
  });

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'ali', 'bora'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'ZIP', code: `ZD-${run}` })).body;
  await call('admin', 'POST', `/projects/${project.id}/members`, { email: `ali-${run}@zd.test` });
  const folder = async (parentId: string, name: string) =>
    (await call('admin', 'POST', '/folders', { parentId, name })).body.id as string;
  paftalar = await folder(project.rootFolderId, 'Paftalar');
  alt = await folder(paftalar, 'Alt');
  await folder(paftalar, 'Boş');
  const silinen = await folder(paftalar, 'Silinen');
  gizli = await folder(project.rootFolderId, 'Gizli');
  bakis = await folder(project.rootFolderId, 'Bakış');
  await level(paftalar, 'ali', 'download');
  await level(bakis, 'ali', 'view');

  await upload(paftalar, 'A.pdf', 'A sürüm 1');
  a = await upload(paftalar, 'A.pdf', 'A sürüm 2');
  b = await upload(alt, 'B.pdf', 'B içerik');
  g = await upload(gizli, 'G.pdf', 'gizli');
  const d = await upload(paftalar, 'D.pdf', 'silinmiş');
  await call('admin', 'DELETE', `/documents/${d.id}`);
  await upload(silinen, 'S.pdf', 'silinen klasörde');
  ic = await upload(await folder(silinen, 'İç'), 'I.pdf', 'çöpteki klasörün altında');
  bk = await upload(bakis, 'K.pdf', 'yalnızca görüntüle');
  await call('admin', 'DELETE', `/folders/${silinen}`);
});

afterAll(async () => {
  const ids = Object.values(userId);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await infra.close();
});

describe('ZIP indirme', () => {
  it('klasör alt ağacıyla iner: güncel sürüm, boş klasör; silinenler yok; bilet tek kullanımlık', async () => {
    const res = await zip('ali', { folderIds: [paftalar] });
    expect(res.status).toBe(201);
    const ticket = res.body as ZipDownloadTicket;
    expect(ticket).toMatchObject({ fileCount: 2, expiresInSeconds: 300 });
    expect(ticket.fileName).toMatch(/^Paftalar_\d{8}_\d{2}\.\d{2}\.zip$/);
    expect(ticket.path).toMatch(/^\/downloads\/[\w-]{40,}$/);

    const got = await fetchZip(ticket);
    expect(got.status).toBe(200);
    expect(got.headers['content-type']).toBe('application/zip');
    expect(String(got.headers['content-disposition'])).toContain('attachment');
    expect(got.files).toEqual({
      'Paftalar/A.pdf': 'A sürüm 2',
      'Paftalar/Alt/B.pdf': 'B içerik',
      'Paftalar/Boş/': '',
    });
    expect((await fetchZip(ticket)).status).toBe(404);

    // Her dosya etkinliklerde "İndirildi" olur; bilet ve indirme denetim kaydında
    const logs = await db.auditLog.findMany({
      where: {
        actorId: id('ali'),
        action: { in: ['version.download', 'download.zip', 'download.ticket'] },
      },
    });
    expect(
      logs
        .filter((l) => l.action === 'version.download')
        .map((l) => l.entityId)
        .sort(),
    ).toEqual([a.latestVersion.id, b.latestVersion.id].sort());
    expect(
      logs
        .filter((l) => l.action !== 'version.download')
        .map((l) => l.action)
        .sort(),
    ).toEqual(['download.ticket', 'download.zip']);
  });

  it('doğrudan seçilen dosyanın adına öznitelikler eklenir; klasördeki kopyası tekrarlanmaz', async () => {
    const attr = await db.fileAttribute.create({
      data: { projectId: project.id, name: 'Disiplin', nameSearch: `disiplin`, kind: 'text' },
    });
    await db.versionAttributeValue.create({
      data: { versionId: a.latestVersion.id, attributeId: attr.id, value: 'M/E' },
    });
    const res = await zip('ali', {
      documentIds: [a.id, b.id],
      folderIds: [paftalar],
      nameAttributes: [
        { kind: 'custom', id: attr.id },
        { kind: 'system', key: 'version' },
      ],
      delimiter: '-',
    });
    expect(res.status).toBe(201);
    expect(res.body.fileCount).toBe(2);
    expect(res.body.fileName).toMatch(/^Dosyalar_/);
    expect(Object.keys((await fetchZip(res.body)).files).sort()).toEqual([
      'A-M_E-v2.pdf',
      'B-v1.pdf',
      'Paftalar/Alt/',
      'Paftalar/Boş/',
    ]);
  });

  it('görmeyen 404, İndir seviyesi olmayan 403; üye olmayan 404', async () => {
    expect((await zip('ali', { documentIds: [g.id] })).status).toBe(404);
    expect((await zip('ali', { folderIds: [gizli] })).status).toBe(404);
    expect((await zip('ali', { folderIds: [bakis] })).status).toBe(403);
    expect((await zip('ali', { documentIds: [bk.id] })).status).toBe(403);
    // Çöpteki klasörün alt klasörü de görünmez
    expect((await zip('ali', { documentIds: [ic.id] })).status).toBe(404);
    expect((await zip('ali', { folderIds: [ic.folderId] })).status).toBe(404);
    expect((await zip('bora', { folderIds: [paftalar] })).status).toBe(404);
    expect((await zip('ali', {})).status).toBe(400);
  });

  it('bilet alındıktan sonra yetki kalkarsa ya da süresi geçerse indirme olmaz', async () => {
    const t1 = (await zip('ali', { folderIds: [paftalar] })).body as ZipDownloadTicket;
    const t2 = (await zip('ali', { folderIds: [paftalar] })).body as ZipDownloadTicket;
    await db.downloadTicket.updateMany({
      where: { userId: id('ali'), usedAt: null },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await fetchZip(t1)).status).toBe(404);

    const t3 = (await zip('ali', { folderIds: [paftalar] })).body as ZipDownloadTicket;
    await level(paftalar, 'ali', 'view');
    expect((await fetchZip(t3)).status).toBe(403);
    expect(
      (await app.inject({ method: 'GET', url: '/downloads/olmayan-bilet-degeri-1234' })).statusCode,
    ).toBe(404);
    await level(paftalar, 'ali', 'download');
    expect(t2.path).not.toBe(t1.path);
  });

  it('sınır: toplam boyut 10 GB üstü reddedilir', async () => {
    await db.version.update({
      where: { id: b.latestVersion.id },
      data: { sizeBytes: 11n * 1024n ** 3n },
    });
    const res = await zip('ali', { folderIds: [paftalar] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('zip_too_large');
    await db.version.update({ where: { id: b.latestVersion.id }, data: { sizeBytes: 8n } });
  });
});
