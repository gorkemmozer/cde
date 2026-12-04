// İşaretlemeli PDF dışa aktarma (dilim 2.10d, ADR 0023) – gerçek PostgreSQL ve S3 ile.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { DocumentItem, IssueCategory, PdfExportOptions, Project } from '@cde/shared';
import { strFromU8, unzipSync } from 'fflate';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { overlayLoader, planPdfExport } from './files/pdf-export-plan.js';
import { createInfraDeps } from './infra/deps.js';
import { AUDIENCE, createTestKeys, ISSUER } from './test/helpers.js';

const infra = createInfraDeps(loadConfig());
const db = infra.prisma;
const run = randomUUID().slice(0, 8);
let keys: Awaited<ReturnType<typeof createTestKeys>>;
let app: ReturnType<typeof buildApp>;

type Who = 'admin' | 'ali' | 'veli' | 'bora';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function call(who: Who, method: Method, url: string, payload?: object) {
  const token = await keys.sign({
    sub: `pe-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: `${who}-${run}@pe.test`,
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
async function upload(folderId: string, fileName: string, data: Uint8Array): Promise<DocumentItem> {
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
const ALL: PdfExportOptions = {
  publishedMarkups: true,
  unpublishedMarkups: true,
  publishedIssues: true,
  unpublishedIssues: true,
};
const NONE: PdfExportOptions = {
  publishedMarkups: false,
  unpublishedMarkups: false,
  publishedIssues: false,
  unpublishedIssues: false,
};
const exportReq = (who: Who, documentIds: string[], options = ALL) =>
  call(who, 'POST', `/projects/${project.id}/pdf-exports`, { documentIds, options });
const open = (path: string) => app.inject({ method: 'GET', url: path });
const pdfText = async (bytes: Uint8Array, page: number) => {
  const pdf = await getDocument({ data: bytes.slice() }).promise;
  const content = await (await pdf.getPage(page)).getTextContent();
  await pdf.cleanup();
  return content.items.map((i) => ('str' in i ? i.str : '')).join(' ');
};

let project: Project;
let paftalar = '';
let a: DocumentItem;
let b: DocumentItem;
let txt: DocumentItem;
let broken: DocumentItem;
let issueNumbers: number[] = [];
let typeId = '';
const style = { stroke: '#e03131', width: 2, fill: null, fontSize: 14 };

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'ali', 'veli', 'bora'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Dışa aktarma', code: `PE-${run}` }))
    .body;
  for (const who of ['ali', 'veli'] as const)
    await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `${who}-${run}@pe.test`,
    });
  paftalar = (
    await call('admin', 'POST', '/folders', { parentId: project.rootFolderId, name: 'Paftalar' })
  ).body.id;
  for (const [who, level] of [
    ['ali', 'edit'],
    ['veli', 'download'],
  ] as const)
    await call('admin', 'PUT', `/folders/${paftalar}/permissions`, {
      principalType: 'member',
      principalId: id(who),
      level,
    });
  await call('admin', 'PUT', `/projects/${project.id}/tools/issues/permissions`, {
    principalType: 'member',
    principalId: id('ali'),
    level: 'full',
  });

  const pdf = new Uint8Array(
    await readFile(new URL('../../../samples/cok-sayfali-3.pdf', import.meta.url)),
  );
  a = await upload(paftalar, 'A.pdf', pdf);
  b = await upload(paftalar, 'B.pdf', pdf);
  txt = await upload(paftalar, 'not.txt', new TextEncoder().encode('metin'));
  broken = await upload(paftalar, 'bozuk.pdf', new TextEncoder().encode('%PDF-1.4 bozuk'));

  const markup = async (who: Who, page: number, published: boolean) => {
    const m = await call(who, 'POST', `/versions/${a.latestVersion.id}/markups`, {
      page,
      shape: {
        kind: 'rect',
        points: [
          [0.1, 0.1],
          [0.4, 0.3],
        ],
      },
      style,
    });
    expect(m.status).toBe(201);
    if (published)
      expect((await call(who, 'PATCH', `/markups/${m.body.id}`, { published: true })).status).toBe(
        200,
      );
  };
  await markup('ali', 1, true);
  await markup('ali', 2, false);
  await markup('veli', 1, false);

  const cats = (await call('ali', 'GET', `/projects/${project.id}/issue-types`))
    .body as IssueCategory[];
  typeId = cats[0]?.types[0]?.id ?? '';
  issueNumbers = [];
  for (const draft of [false, true]) {
    const res = await call('ali', 'POST', `/projects/${project.id}/issues`, {
      title: draft ? 'Taslak' : 'Açık',
      typeId,
      draft,
      placement: { kind: 'pdf', versionId: a.latestVersion.id, page: 1, x: 0.5, y: 0.5 },
    });
    expect(res.status).toBe(201);
    issueNumbers.push(res.body.number);
  }
});

afterAll(async () => {
  const ids = Object.values(userId);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await infra.close();
});

describe('görünürlük (işaretleme ve pin seçimi)', () => {
  const overlays = async (who: Who, options: PdfExportOptions) => {
    const actor = { id: id(who), roles: [] };
    const plan = await planPdfExport(db, actor, project.id, {
      documentIds: [a.id],
      options,
      nameAttributes: [],
      delimiter: '_',
    });
    const file = plan.files[0];
    if (!file) throw new Error('plan boş');
    return (await overlayLoader(db, actor, project.id, options))(file, paftalar);
  };

  it('yayımlanmamış işaretlemeyi yalnızca oluşturan alır; pinler Issue yetkisiyle', async () => {
    const ali = await overlays('ali', ALL);
    expect(ali.markups.map((m) => m.page).sort()).toEqual([1, 2]);
    expect(ali.pins.map((p) => p.label).sort()).toEqual(issueNumbers.map(String).sort());
    expect(ali.pins.find((p) => p.label === String(issueNumbers[1]))?.color).toBe('#868e96');

    // veli: yayımlanmış + kendi taslağı; Issue aracı yetkisi yok → pin yok
    const veli = await overlays('veli', ALL);
    expect(veli.markups).toHaveLength(2);
    expect(veli.pins).toEqual([]);
  });

  it('seçenekler: yalnızca yayımlanmışlar ya da hiçbiri', async () => {
    const pub = await overlays('ali', { ...NONE, publishedMarkups: true, publishedIssues: true });
    expect(pub.markups.map((m) => m.page)).toEqual([1]);
    expect(pub.pins.map((p) => p.label)).toEqual([String(issueNumbers[0])]);
    const draftsOnly = await overlays('ali', {
      ...NONE,
      unpublishedMarkups: true,
      unpublishedIssues: true,
    });
    expect(draftsOnly.markups.map((m) => m.page)).toEqual([2]);
    expect(draftsOnly.pins.map((p) => p.label)).toEqual([String(issueNumbers[1])]);
    expect(await overlays('ali', NONE)).toEqual({ markups: [], pins: [] });
  });

  it("silinen Issue'ya bağlı işaretleme çıkmaz", async () => {
    const m = await call('ali', 'POST', `/versions/${a.latestVersion.id}/markups`, {
      page: 3,
      shape: {
        kind: 'rect',
        points: [
          [0.1, 0.1],
          [0.2, 0.2],
        ],
      },
      style,
    });
    const issue = await call('ali', 'POST', `/projects/${project.id}/issues`, {
      title: 'Silinecek',
      typeId,
      placement: { kind: 'pdf', versionId: a.latestVersion.id, page: 3, x: 0.15, y: 0.15 },
      markupIds: [m.body.id],
    });
    expect(issue.status).toBe(201);
    expect((await overlays('ali', ALL)).markups.map((x) => x.page)).toContain(3);
    await call('ali', 'POST', `/issues/${issue.body.id}/delete`, { reason: 'test' });
    expect((await overlays('ali', ALL)).markups.map((x) => x.page)).not.toContain(3);
  });
});

describe('dışa aktarma uç noktaları', () => {
  it('tek PDF doğrudan iner: pin numarası sayfada; bilet tek kullanımlık; etkinlik yazılır', async () => {
    const res = await exportReq('ali', [a.id]);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ fileName: 'A.pdf', fileCount: 1 });
    const got = await open(res.body.path);
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-type']).toBe('application/pdf');
    const bytes = new Uint8Array(got.rawPayload);
    expect(await pdfText(bytes, 1)).toContain(String(issueNumbers[0]));
    expect((await open(res.body.path)).statusCode).toBe(404);
    const logs = await db.auditLog.findMany({
      where: { actorId: id('ali'), action: 'version.export', entityId: a.latestVersion.id },
    });
    expect(logs).toHaveLength(1);
  });

  it('birden çok dosya ZIP iner; okunamayan PDF hata listesine yazılır', async () => {
    const res = await exportReq('ali', [a.id, broken.id, b.id]);
    expect(res.status).toBe(201);
    expect(res.body.fileName).toMatch(/^Dışa aktarılan_\d{8}_\d{2}\.\d{2}\.zip$/);
    const got = await open(res.body.path);
    expect(got.statusCode).toBe(200);
    const files = unzipSync(new Uint8Array(got.rawPayload));
    expect(Object.keys(files).sort()).toEqual(['A.pdf', 'B.pdf', 'Dışa aktarma hataları.txt']);
    expect(strFromU8(files['Dışa aktarma hataları.txt'] ?? new Uint8Array())).toContain(
      'bozuk.pdf: PDF okunamadı',
    );
    // İşaretlemesi olmayan PDF olduğu gibi kalır
    expect(files['B.pdf']?.length).toBe(b.latestVersion.sizeBytes);
  });

  it('tek bozuk PDF 422; PDF olmayan 400; görmeyen 404; İndir seviyesi yeter', async () => {
    const one = await exportReq('ali', [broken.id]);
    expect((await open(one.body.path)).statusCode).toBe(422);
    const notPdf = await exportReq('ali', [txt.id]);
    expect(notPdf.status).toBe(400);
    expect(notPdf.body.error).toBe('not_pdf');
    expect((await exportReq('bora', [a.id])).status).toBe(404);
    expect((await exportReq('veli', [a.id])).status).toBe(201);
    expect(
      (await call('ali', 'POST', `/projects/${project.id}/pdf-exports`, { documentIds: [] }))
        .status,
    ).toBe(400);
  });
});

describe('yeni sürüm', () => {
  it('eski sürüme konmuş pin soluk; işaretlemeler yeni sürüme aktarılmış', async () => {
    const pdf = new Uint8Array(
      await readFile(new URL('../../../samples/cok-sayfali-3.pdf', import.meta.url)),
    );
    const v2 = await upload(paftalar, 'A.pdf', pdf);
    expect(v2.latestVersion.number).toBe(2);
    const actor = { id: id('ali'), roles: [] };
    const plan = await planPdfExport(db, actor, project.id, {
      documentIds: [a.id],
      options: ALL,
      nameAttributes: [],
      delimiter: '_',
    });
    const file = plan.files[0];
    if (!file) throw new Error('plan boş');
    expect(file.versionId).toBe(v2.latestVersion.id);
    const got = await (await overlayLoader(db, actor, project.id, ALL))(file, paftalar);
    expect(got.pins.length).toBeGreaterThan(0);
    expect(got.pins.every((p) => p.dimmed)).toBe(true);
    expect(got.markups.map((m) => m.page).sort()).toEqual([1, 2]);
  });
});
