// Proje içi arama – gerçek PostgreSQL ve S3 ile (adlar gerçek yükleme akışıyla oluşturulur).
import { randomUUID } from 'node:crypto';
import type { Project, SearchResult } from '@cde/shared';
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
let project: Project;
type Who = 'admin' | 'editor' | 'viewer' | 'outsider';
const userId: Partial<Record<Who, string>> = {};

async function call(who: Who, method: 'GET' | 'POST', url: string, payload?: object) {
  const token = await keys.sign({
    sub: `se-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    email: `${who}-${run}@se.test`,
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

async function upload(who: Who, folderId: string, fileName: string) {
  const data = Buffer.from(`içerik ${fileName}`);
  const s = (
    await call(who, 'POST', `/folders/${folderId}/uploads`, { fileName, sizeBytes: data.length })
  ).body;
  const { parts } = (await call(who, 'POST', `/uploads/${s.uploadId}/parts`, { partNumbers: [1] }))
    .body;
  const put = await fetch(parts[0].url, { method: 'PUT', body: data });
  return call(who, 'POST', `/uploads/${s.uploadId}/complete`, {
    parts: [{ partNumber: 1, etag: put.headers.get('etag') }],
  });
}

const search = async (who: Who, query: Record<string, string>) => {
  const res = await call(
    who,
    'GET',
    `/projects/${project.id}/search?${new URLSearchParams(query)}`,
  );
  return { status: res.status, body: res.body as SearchResult };
};
const docNames = (r: SearchResult) => r.documents.map((d) => d.document.name);

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'editor', 'viewer', 'outsider'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Arama', code: `SE-${run}` })).body;
  await call('admin', 'POST', `/projects/${project.id}/members`, {
    email: `editor-${run}@se.test`,
    rootLevel: 'edit',
  });
  await call('admin', 'POST', `/projects/${project.id}/members`, {
    email: `viewer-${run}@se.test`,
    rootLevel: 'download',
  });
  const statik = (
    await call('editor', 'POST', '/folders', { parentId: project.rootFolderId, name: 'Statik' })
  ).body;
  const celik = (
    await call('editor', 'POST', '/folders', { parentId: statik.id, name: 'Çelik Detaylar' })
  ).body;
  await upload('editor', celik.id, 'ÇELİK BAĞLANTI DETAYI.pdf');
  await upload('editor', celik.id, 'çelik-model.ifc');
  await upload('admin', project.rootFolderId, 'Isı Yalıtımı Raporu.docx');
  await upload('admin', project.rootFolderId, 'Zemin Kat Planı.pdf');
});

afterAll(async () => {
  const ids = Object.values(userId);
  for (const v of await db.version.findMany({
    where: { document: { projectId: project.id } },
    select: { storageKey: true },
  })) {
    await infra.deps.storage.delete(v.storageKey).catch(() => undefined);
  }
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await infra.close();
});

describe('arama', () => {
  it('Türkçe ve aksansız yazımlar aynı sonucu bulur; klasörler de listelenir', async () => {
    for (const q of ['çelik', 'ÇELİK', 'celik', 'CELIK']) {
      const { body } = await search('viewer', { q });
      expect(docNames(body).sort(), q).toEqual(
        ['ÇELİK BAĞLANTI DETAYI.pdf', 'çelik-model.ifc'].sort(),
      );
      expect(
        body.folders.map((f) => f.folder.name),
        q,
      ).toEqual(['Çelik Detaylar']);
    }
  });

  it('ı/İ: "isi" ve "ISI" "Isı Yalıtımı" belgesini bulur', async () => {
    expect(docNames((await search('viewer', { q: 'isi' })).body)).toEqual([
      'Isı Yalıtımı Raporu.docx',
    ]);
    expect(docNames((await search('viewer', { q: 'ISI' })).body)).toEqual([
      'Isı Yalıtımı Raporu.docx',
    ]);
  });

  it('sonuçlar kökten klasör yolunu taşır', async () => {
    const { body } = await search('viewer', { q: 'bağlantı' });
    expect(body.documents[0]?.path.map((p) => p.name)).toEqual([
      'Proje Dosyaları',
      'Statik',
      'Çelik Detaylar',
    ]);
  });

  it('tür filtresi uzantıya göre süzer; filtre tek başına da kullanılabilir', async () => {
    expect(docNames((await search('viewer', { q: 'celik', type: 'pdf' })).body)).toEqual([
      'ÇELİK BAĞLANTI DETAYI.pdf',
    ]);
    const onlyPdf = (await search('viewer', { type: 'pdf' })).body;
    expect(docNames(onlyPdf).sort()).toEqual(
      ['ÇELİK BAĞLANTI DETAYI.pdf', 'Zemin Kat Planı.pdf'].sort(),
    );
    expect(onlyPdf.folders).toEqual([]); // filtre varken klasör listelenmez
  });

  it('yükleyen ve tarih filtreleri son sürüme uygulanır', async () => {
    const byAdmin = (await search('viewer', { uploadedBy: userId.admin ?? '' })).body;
    expect(docNames(byAdmin).sort()).toEqual(
      ['Isı Yalıtımı Raporu.docx', 'Zemin Kat Planı.pdf'].sort(),
    );
    const today = new Date().toISOString().slice(0, 10);
    expect(
      (await search('viewer', { q: 'plan', from: today, to: today })).body.documents,
    ).toHaveLength(1);
    expect((await search('viewer', { q: 'plan', to: '2020-01-01' })).body.documents).toHaveLength(
      0,
    );
  });

  it('boş sorgu boş sonuç; geçersiz tür 400; üye olmayan 404', async () => {
    expect((await search('viewer', {})).body).toEqual({
      folders: [],
      documents: [],
      truncated: false,
    });
    expect((await search('viewer', { q: 'x', type: 'exe' })).status).toBe(400);
    expect((await search('outsider', { q: 'celik' })).status).toBe(404);
  });

  it('yalnızca görüntüleme yetkisi olan klasörler aranır (ADR 0010)', async () => {
    await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `outsider-${run}@se.test`,
    });
    // Yetkisiz üye: hiçbir şey bulamaz
    expect(docNames((await search('outsider', { q: 'celik' })).body)).toEqual([]);
    expect((await search('outsider', { q: 'statik' })).body.folders).toEqual([]);

    // Statik'te Görüntüle: Statik altı bulunur, kökteki belgeler bulunmaz
    const statik = await db.folder.findFirstOrThrow({
      where: { projectId: project.id, name: 'Statik' },
    });
    await db.folderPermission.create({
      data: {
        folderId: statik.id,
        principalType: 'member',
        principalId: userId.outsider ?? '',
        level: 'view',
      },
    });
    expect(docNames((await search('outsider', { q: 'celik' })).body)).toHaveLength(2);
    expect(docNames((await search('outsider', { q: 'yalitim' })).body)).toEqual([]);
    const folders = (await search('outsider', { q: 'celik' })).body.folders;
    expect(folders.map((f) => f.folder.myLevel)).toEqual(['view']);
  });
});
