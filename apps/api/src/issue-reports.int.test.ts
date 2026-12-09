// Issue listesi, kayıtlı süzgeçler, toplu işlemler ve dışa aktarma (dilim 2.6c) – gerçek
// PostgreSQL ve S3 ile. Raporlar geri okunarak (exceljs, pdf.js) denetlenir.
import { randomUUID } from 'node:crypto';
import type { Issue, IssueConfig, IssueSavedFilter, Project } from '@cde/shared';
import ExcelJS from 'exceljs';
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
// 1×1 piksel PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

type Who = 'admin' | 'can' | 'ece' | 'mert';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function token(who: Who) {
  return keys.sign({
    sub: `ir-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: `${who}-${run}@ir.test`,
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
async function exportFile(who: Who, body: object) {
  const res = await app.inject({
    method: 'POST',
    url: `/projects/${project.id}/issues/export`,
    headers: { authorization: `Bearer ${await token(who)}` },
    payload: body as Record<string, unknown>,
  });
  return { status: res.statusCode, headers: res.headers, bytes: res.rawPayload };
}
async function pdfText(bytes: Buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  let text = '';
  let images = 0;
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    text += content.items.map((i) => ('str' in i ? i.str : '')).join(' ') + '\n';
    const ops = await page.getOperatorList();
    images += ops.fnArray.filter((f) => f === pdfjs.OPS.paintImageXObject).length;
  }
  return { text, images, pages: doc.numPages };
}

let project: Project;
let typeA = '';
let typeB = '';
let blok = '';
const issues: Record<string, string> = {};
const listTitles = async (who: Who, query: string) =>
  ((await call(who, 'GET', `/projects/${project.id}/issues?${query}`)).body.items as Issue[]).map(
    (i) => i.title,
  );
const member = (who: Who) => ({ principalType: 'member', principalId: id(who) });

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'can', 'ece', 'mert'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Rapor Çatı', code: `IR-${run}` }))
    .body;
  for (const who of ['can', 'ece', 'mert'] as const)
    await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `${who}-${run}@ir.test`,
      companyId: null,
    });
  const perms = `/projects/${project.id}/tools/issues/permissions`;
  await call('admin', 'PUT', perms, { ...member('can'), level: 'full' });
  await call('admin', 'PUT', perms, { ...member('mert'), level: 'manage' });
  const c = (await call('admin', 'GET', `/projects/${project.id}/issue-config`))
    .body as IssueConfig;
  typeA = c.categories[0]?.types[0]?.id ?? '';
  typeB = c.categories[1]?.types[0]?.id ?? '';
  const f = await call('admin', 'POST', `/projects/${project.id}/issue-custom-fields`, {
    name: 'Blok',
    kind: 'list',
    options: ['A', 'B'],
  });
  blok = (f.body as IssueConfig).customFields[0]?.id ?? '';
  await call('admin', 'PATCH', `/issue-types/${typeA}`, { fields: { custom: [blok] } });
  // Ece yalnızca A tipini görür
  await call('admin', 'PUT', perms, { ...member('ece'), level: 'full', issueTypes: [typeA] });

  const add = async (who: Who, body: Record<string, unknown>) => {
    const r = await call(who, 'POST', `/projects/${project.id}/issues`, body);
    issues[body.title as string] = r.body.id;
  };
  await add('can', {
    title: 'Çatı sızıntısı',
    typeId: typeA,
    priority: 'high',
    assignee: member('mert'),
    dueDate: '2026-12-10',
    custom: { [blok]: 'B' },
    description: 'Kuzey cephe, ğüşıöç',
  });
  await add('mert', { title: 'Zemin çatlağı', typeId: typeA, dueDate: '2026-11-01' });
  await add('mert', { title: '=HYPERLINK("http://x")', typeId: typeB, priority: 'low' });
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

describe('liste süzgeçleri ve sıralama', () => {
  it('atanan, öncelik, özel alan, tarih ve oluşturan süzgeçleri', async () => {
    expect(await listTitles('can', `assignee=member:${id('mert')}`)).toEqual(['Çatı sızıntısı']);
    expect(await listTitles('can', 'assignee=none&sort=title&dir=asc')).toEqual([
      '=HYPERLINK("http://x")',
      'Zemin çatlağı',
    ]);
    expect(await listTitles('can', 'priority=high,low&sort=priority&dir=desc')).toEqual([
      'Çatı sızıntısı',
      '=HYPERLINK("http://x")',
    ]);
    const custom = encodeURIComponent(JSON.stringify({ [blok]: ['B'] }));
    expect(await listTitles('can', `custom=${custom}`)).toEqual(['Çatı sızıntısı']);
    expect(await listTitles('can', 'dueTo=2026-11-30')).toEqual(['Zemin çatlağı']);
    expect(await listTitles('can', 'createdByMe=true')).toEqual(['Çatı sızıntısı']);
    expect(await listTitles('can', 'sort=title&dir=asc')).toEqual([
      '=HYPERLINK("http://x")',
      'Çatı sızıntısı',
      'Zemin çatlağı',
    ]);
    expect((await call('can', 'GET', `/projects/${project.id}/issues?assignee=x`)).status).toBe(
      400,
    );
  });
});

describe('kayıtlı süzgeçler', () => {
  const url = () => `/projects/${project.id}/issue-filters`;
  let mine: IssueSavedFilter;

  it('kişisel süzgeç yalnızca sahibine; paylaşmayı yönetenler yapar', async () => {
    const r = await call('can', 'POST', url(), {
      name: 'Yüksek öncelik',
      query: { priority: 'high', sort: 'dueDate' },
    });
    expect(r.status).toBe(201);
    mine = r.body;
    expect(mine).toMatchObject({ shared: false, canEdit: true, query: { priority: 'high' } });
    expect((await call('can', 'POST', url(), { name: 'P', shared: true, query: {} })).status).toBe(
      403,
    );
    expect((await call('can', 'PATCH', `/issue-filters/${mine.id}`, { shared: true })).status).toBe(
      403,
    );
    const shared = await call('mert', 'POST', url(), {
      name: 'Termini geçmiş',
      shared: true,
      query: { overdue: 'true' },
    });
    expect(shared.status).toBe(201);
    const ece = (await call('ece', 'GET', url())).body as IssueSavedFilter[];
    expect(ece.map((f) => [f.name, f.canEdit])).toEqual([['Termini geçmiş', false]]);
    expect((await call('ece', 'PATCH', `/issue-filters/${mine.id}`, { name: 'X' })).status).toBe(
      404,
    );
    expect(
      (await call('ece', 'PATCH', `/issue-filters/${shared.body.id}`, { name: 'X' })).status,
    ).toBe(403);
  });

  it('geçersiz sorgu reddedilir; sahibi yeniden adlandırır ve siler', async () => {
    expect(
      (await call('can', 'POST', url(), { name: 'Kötü', query: { bilinmez: '1' } })).status,
    ).toBe(400);
    expect(
      (await call('can', 'POST', url(), { name: 'Kötü', query: { status: 'yok' } })).status,
    ).toBe(400);
    const up = await call('can', 'PATCH', `/issue-filters/${mine.id}`, { name: 'Acil' });
    expect(up.body.name).toBe('Acil');
    expect((await call('can', 'DELETE', `/issue-filters/${mine.id}`)).status).toBe(204);
    expect(
      await db.auditLog.count({
        where: { entityId: mine.id, action: { startsWith: 'issue.filter' } },
      }),
    ).toBe(3);
  });
});

describe('dışa aktarma', () => {
  beforeAll(async () => {
    const issueId = issues['Çatı sızıntısı'];
    const start = await call('can', 'POST', `/issues/${issueId}/attachments/uploads`, {
      fileName: 'cephe.png',
      sizeBytes: PNG.length,
    });
    const parts = await call('can', 'POST', `/uploads/${start.body.uploadId}/parts`, {
      partNumbers: [1],
    });
    const put = await fetch(parts.body.parts[0].url, { method: 'PUT', body: PNG });
    await call('can', 'POST', `/uploads/${start.body.uploadId}/complete`, {
      parts: [{ partNumber: 1, etag: put.headers.get('etag') ?? '' }],
    });
    await call('mert', 'POST', `/issues/${issueId}/comments`, { body: 'Yalıtım değişecek' });
  });

  it('XLSX: görünen Issue’lar, Türkçe başlıklar, formül etkisiz; tipi görünmeyen yok', async () => {
    const res = await exportFile('ece', { format: 'xlsx', title: 'Haftalık' });
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain("filename*=UTF-8''Haftal%C4%B1k.xlsx");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.bytes as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('Issue');
    const header = (ws?.getRow(1).values as unknown[]).slice(1);
    expect(header.slice(0, 5)).toEqual(['No', 'Title', 'Status', 'Category', 'Type']);
    expect(header).toContain('Blok');
    const titles = [2, 3, 4].map((r) => ws?.getRow(r).getCell(2).value);
    expect(titles).toEqual(['Zemin çatlağı', 'Çatı sızıntısı', null]);

    const all = await exportFile('can', { format: 'xlsx', query: { sort: 'title', dir: 'asc' } });
    const wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load(all.bytes as unknown as ArrayBuffer);
    const cell = wb2.getWorksheet('Issue')?.getRow(2).getCell(2);
    expect(cell?.value).toBe(`'=HYPERLINK("http://x")`);
    expect(cell?.formula).toBeUndefined();
    const audit = await db.auditLog.findFirst({
      where: { projectId: project.id, action: 'issue.export', actorId: id('ece') },
    });
    expect(audit?.data).toMatchObject({ format: 'xlsx', count: 2, omitted: 0 });
  });

  it('PDF özet ve ayrıntılı: Türkçe metin, yorum ve fotoğraf; seçim ve süzgeç uygulanır', async () => {
    const summary = await exportFile('can', {
      format: 'pdf',
      title: 'Özet rapor',
      ids: [issues['Çatı sızıntısı'], issues['Zemin çatlağı']],
    });
    expect(summary.status).toBe(200);
    expect(summary.headers['content-type']).toBe('application/pdf');
    const s = await pdfText(summary.bytes);
    expect(s.text).toContain('Çatı sızıntısı');
    expect(s.text).toContain('Zemin çatlağı');
    expect(s.text).not.toContain('HYPERLINK');
    expect(s.text).toContain('Issues: 2');

    const detail = await exportFile('can', {
      format: 'pdf',
      layout: 'detail',
      query: { createdByMe: 'true' },
      options: { cover: false },
    });
    const d = await pdfText(detail.bytes);
    expect(d.text).toContain('#1 Çatı sızıntısı');
    expect(d.text).toContain('Kuzey cephe, ğüşıöç');
    expect(d.text).toContain('Yalıtım değişecek');
    expect(d.text).toContain('Blok');
    expect(d.images).toBe(1);
    expect(d.text).not.toContain('Zemin çatlağı');

    const bare = await exportFile('can', {
      format: 'pdf',
      layout: 'detail',
      ids: [issues['Çatı sızıntısı']],
      options: { photos: false, comments: false },
    });
    const b = await pdfText(bare.bytes);
    expect(b.images).toBe(0);
    expect(b.text).not.toContain('Yalıtım değişecek');
  });

  it('ayrıntılı XLSX yok; başka projenin Issue’su seçilse de girmez', async () => {
    expect((await exportFile('can', { format: 'xlsx', layout: 'detail' })).status).toBe(400);
    const res = await exportFile('ece', { format: 'pdf', ids: [issues['=HYPERLINK("http://x")']] });
    expect((await pdfText(res.bytes)).text).toContain('Issues: 0');
  });
});

describe('toplu silme ve geri yükleme', () => {
  it('uygun olanlar işlenir, diğerleri nedeniyle döner', async () => {
    const ids = [issues['Çatı sızıntısı'], issues['Zemin çatlağı'], randomUUID()];
    const del = await call('can', 'POST', `/projects/${project.id}/issues/bulk-delete`, {
      ids,
      reason: 'Toplu temizlik',
    });
    expect(del.status).toBe(200);
    expect(del.body.done).toEqual([issues['Çatı sızıntısı']]);
    expect(del.body.failed.map((f: { message: string }) => f.message)).toEqual([
      'You do not have permission to do this',
      'Issue not found',
    ]);
    const restore = await call('mert', 'POST', `/projects/${project.id}/issues/bulk-restore`, {
      ids: [issues['Çatı sızıntısı'], issues['Zemin çatlağı']],
    });
    expect(restore.body.done).toEqual([issues['Çatı sızıntısı']]);
    expect(restore.body.failed[0].message).toBe('The Issue is not deleted');
    expect(
      await db.recordActivity.count({
        where: {
          recordId: issues['Çatı sızıntısı'] ?? '',
          kind: 'deleted',
          data: { equals: { reason: 'Toplu temizlik' } },
        },
      }),
    ).toBe(1);
  });

  it('başka projenin (görebildiği) Issue’su bu projeden işlenmez', async () => {
    const other = (await call('admin', 'POST', '/projects', { name: 'Diğer', code: `IR2-${run}` }))
      .body as Project;
    await call('admin', 'POST', `/projects/${other.id}/members`, {
      email: `can-${run}@ir.test`,
      companyId: null,
    });
    await call('admin', 'PUT', `/projects/${other.id}/tools/issues/permissions`, {
      ...member('can'),
      level: 'full',
    });
    const oc = (await call('can', 'GET', `/projects/${other.id}/issue-config`)).body as IssueConfig;
    const foreign = (
      await call('can', 'POST', `/projects/${other.id}/issues`, {
        title: 'Başka proje',
        typeId: oc.categories[0]?.types[0]?.id,
      })
    ).body.id as string;
    const del = await call('can', 'POST', `/projects/${project.id}/issues/bulk-delete`, {
      ids: [foreign],
    });
    expect(del.body.failed).toEqual([{ id: foreign, message: 'Issue not found' }]);
    expect((await db.record.findUniqueOrThrow({ where: { id: foreign } })).deletedAt).toBeNull();
  });
});
