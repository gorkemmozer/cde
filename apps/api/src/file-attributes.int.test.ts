// Dosya öznitelikleri ve ayrıntılar paneli (dilim 2.10a) – gerçek PostgreSQL ve S3 ile.
import { randomUUID } from 'node:crypto';
import type {
  DocumentDetails,
  DocumentItem,
  FileAttribute,
  FolderAttributes,
  FolderContents,
  Project,
} from '@cde/shared';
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

type Who = 'admin' | 'ali' | 'veli' | 'can' | 'deniz' | 'bora';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function call(who: Who, method: Method, url: string, payload?: object) {
  const token = await keys.sign({
    sub: `fa-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: `${who}-${run}@fa.test`,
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
  return (
    await call(who, 'POST', `/uploads/${start.body.uploadId}/complete`, {
      parts: [{ partNumber: 1, etag: put.headers.get('etag') ?? '' }],
    })
  ).body;
}

let project: Project;
let paftalar = '';
let alt = '';
let arsiv = '';
const attrs: Record<string, FileAttribute> = {};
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
  for (const who of ['admin', 'ali', 'veli', 'can', 'deniz', 'bora'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Öznitelik', code: `FA-${run}` }))
    .body;
  for (const who of ['ali', 'veli', 'can', 'deniz', 'bora'] as const)
    await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `${who}-${run}@fa.test`,
    });
  const folder = async (parentId: string, name: string) =>
    (await call('admin', 'POST', '/folders', { parentId, name })).body.id as string;
  paftalar = await folder(project.rootFolderId, 'Paftalar');
  alt = await folder(paftalar, 'Alt');
  arsiv = await folder(project.rootFolderId, 'Arşiv');
  await level(paftalar, 'ali', 'edit');
  await level(paftalar, 'veli', 'upload');
  await level(paftalar, 'can', 'manage');
  await level(paftalar, 'deniz', 'view');
  await level(arsiv, 'ali', 'edit');
});

afterAll(async () => {
  const ids = Object.values(userId);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await infra.close();
});

describe('öznitelik tanımları', () => {
  it('yalnızca proje yöneticisi oluşturur; ad tekil, liste değer ister, tür değişmez', async () => {
    const url = `/projects/${project.id}/file-attributes`;
    expect((await call('can', 'POST', url, { name: 'X', kind: 'text' })).status).toBe(403);
    for (const body of [
      { name: 'Disiplin', kind: 'list', options: ['MİM', 'STR'] },
      { name: 'Revizyon tarihi', kind: 'date' },
      { name: 'Not', kind: 'text', description: 'Serbest açıklama' },
    ]) {
      const r = await call('admin', 'POST', url, body);
      expect(r.status).toBe(201);
      attrs[body.name] = r.body;
    }
    expect((await call('admin', 'POST', url, { name: 'disiplin', kind: 'text' })).status).toBe(409);
    expect((await call('admin', 'POST', url, { name: 'Y', kind: 'list' })).status).toBe(400);
    const up = await call('admin', 'PATCH', `/file-attributes/${attrs.Disiplin?.id}`, {
      options: ['MİM', 'STR', 'ELK'],
    });
    expect(up.body.options).toEqual(['MİM', 'STR', 'ELK']);
    expect(
      (await call('admin', 'PATCH', `/file-attributes/${attrs.Not?.id}`, { options: ['A'] }))
        .status,
    ).toBe(400);
    // Üye listeyi görür (Türkçe sıralı)
    const list = (await call('deniz', 'GET', url)).body as FileAttribute[];
    expect(list.map((a) => a.name)).toEqual(['Disiplin', 'Not', 'Revizyon tarihi']);
  });
});

describe('klasör ayarı', () => {
  it('Düzenle ekler; zorunluluk ve çıkarma Yönet ister; alt klasör devralır ya da kendi ayarını yapar', async () => {
    const url = `/folders/${paftalar}/attributes`;
    const add = await call('ali', 'PUT', url, {
      inherit: false,
      items: [
        { attributeId: attrs.Disiplin?.id, required: false },
        { attributeId: attrs.Not?.id, required: false },
      ],
    });
    expect(add.status).toBe(200);
    expect(add.body).toMatchObject({ own: true, canEdit: true, canManage: false });
    const items = (required: boolean) => [
      { attributeId: attrs.Disiplin?.id, required },
      { attributeId: attrs.Not?.id, required: false },
    ];
    expect((await call('ali', 'PUT', url, { inherit: false, items: items(true) })).status).toBe(
      403,
    );
    expect(
      (await call('ali', 'PUT', url, { inherit: false, items: items(false).slice(0, 1) })).status,
    ).toBe(403);
    expect((await call('veli', 'PUT', url, { inherit: false, items: items(false) })).status).toBe(
      403,
    );
    expect((await call('can', 'PUT', url, { inherit: false, items: items(true) })).status).toBe(
      200,
    );

    const sub = (await call('deniz', 'GET', `/folders/${alt}/attributes`)).body as FolderAttributes;
    expect(sub).toMatchObject({ own: false, inheritedFrom: { id: paftalar, name: 'Paftalar' } });
    expect(sub.items).toEqual(items(true));
    const contents = (await call('deniz', 'GET', `/folders/${alt}`)).body as FolderContents;
    expect(contents.attributes.map((a) => [a.name, a.required])).toEqual([
      ['Disiplin', true],
      ['Not', false],
    ]);

    // Alt klasör kendi ayarı; sonra yeniden devral
    await call('can', 'PUT', `/folders/${alt}/attributes`, {
      inherit: false,
      items: [{ attributeId: attrs['Revizyon tarihi']?.id, required: false }],
    });
    expect(
      ((await call('deniz', 'GET', `/folders/${alt}`)).body as FolderContents).attributes.map(
        (a) => a.name,
      ),
    ).toEqual(['Revizyon tarihi']);
    await call('can', 'PUT', `/folders/${alt}/attributes`, { inherit: true });
    expect((await call('deniz', 'GET', `/folders/${alt}/attributes`)).body.own).toBe(false);
    expect(
      (
        await call('admin', 'PUT', url, {
          inherit: false,
          items: [{ attributeId: randomUUID(), required: false }],
        })
      ).body.error,
    ).toBe('invalid_attribute');
    // Görünmeyen klasör 404
    expect((await call('bora', 'GET', url)).status).toBe(404);
  });
});

describe('değerler', () => {
  let mine: DocumentItem;
  let other: DocumentItem;

  beforeAll(async () => {
    mine = await upload('veli', paftalar, 'S-101.pdf');
    other = await upload('admin', paftalar, 'S-102.pdf');
  });

  it('kendi dosyasında Yükle, başkasınınkinde Düzenle; geçersiz değer ve klasörde olmayan öznitelik 400', async () => {
    const put = (who: Who, docId: string, values: Record<string, string | null>) =>
      call(who, 'PUT', `/documents/${docId}/attributes`, { values });
    const ok = await put('veli', mine.id, {
      [attrs.Disiplin?.id ?? '']: 'STR',
      [attrs.Not?.id ?? '']: ' Kat planı ',
    });
    expect(ok.status).toBe(200);
    expect((ok.body as DocumentItem).attributes).toEqual({
      [attrs.Disiplin?.id ?? '']: 'STR',
      [attrs.Not?.id ?? '']: 'Kat planı',
    });
    expect((await put('veli', other.id, { [attrs.Not?.id ?? '']: 'x' })).status).toBe(403);
    expect((await put('ali', other.id, { [attrs.Disiplin?.id ?? '']: 'MİM' })).status).toBe(200);
    expect((await put('ali', other.id, { [attrs.Disiplin?.id ?? '']: 'YOK' })).body.error).toBe(
      'invalid_attribute',
    );
    expect(
      (await put('ali', other.id, { [attrs['Revizyon tarihi']?.id ?? '']: '2026-12-04' })).body
        .error,
    ).toBe('invalid_attribute');
    expect((await put('deniz', other.id, { [attrs.Not?.id ?? '']: 'x' })).status).toBe(403);
    // Boş değer siler
    await put('veli', mine.id, { [attrs.Not?.id ?? '']: '' });
    const contents = (await call('deniz', 'GET', `/folders/${paftalar}`)).body as FolderContents;
    expect(contents.documents.find((d) => d.id === mine.id)?.attributes).toEqual({
      [attrs.Disiplin?.id ?? '']: 'STR',
    });
    const audit = await db.auditLog.findFirst({
      where: { entityId: mine.id, action: 'document.attributes' },
      orderBy: { createdAt: 'asc' },
    });
    expect(audit?.data).toMatchObject({ attributes: ['Disiplin', 'Not'] });
  });

  it('başkası kilitlediyse 423; yeni sürüme ve kopyaya aktarılır', async () => {
    await call('admin', 'PUT', `/documents/${other.id}/lock`, { locked: true });
    expect(
      (
        await call('ali', 'PUT', `/documents/${other.id}/attributes`, {
          values: { [attrs.Not?.id ?? '']: 'x' },
        })
      ).status,
    ).toBe(423);
    await call('admin', 'PUT', `/documents/${other.id}/lock`, { locked: false });

    const v2 = await upload('veli', paftalar, 'S-101.pdf');
    expect(v2.latestVersion.number).toBe(2);
    expect(v2.attributes).toEqual({ [attrs.Disiplin?.id ?? '']: 'STR' });
    const copy = await call('ali', 'POST', `/documents/${mine.id}/copy`, { targetFolderId: arsiv });
    expect(copy.status).toBe(201);
    expect((copy.body as DocumentItem).attributes).toEqual({ [attrs.Disiplin?.id ?? '']: 'STR' });
  });

  it('toplu düzenleme: hepsi geçerliyse yazılır, biri hatalıysa hiçbiri', async () => {
    const url = `/folders/${paftalar}/attribute-values`;
    const D = attrs.Disiplin?.id ?? '';
    const bad = await call('ali', 'PATCH', url, {
      rows: [
        { documentId: mine.id, values: { [D]: 'ELK' } },
        { documentId: other.id, values: { [D]: 'YOK' } },
      ],
    });
    expect(bad.status).toBe(400);
    const after = (await call('ali', 'GET', `/folders/${paftalar}`)).body as FolderContents;
    expect(after.documents.find((d) => d.id === mine.id)?.attributes[D]).toBe('STR');
    const ok = await call('ali', 'PATCH', url, {
      rows: [
        { documentId: mine.id, values: { [D]: 'ELK' } },
        { documentId: other.id, values: { [D]: 'ELK' } },
      ],
    });
    expect(ok.body).toEqual({ updated: 2 });
    // Başka klasörün dosyası bu klasörün toplu düzenlemesine giremez
    const elsewhere = await upload('admin', arsiv, 'Z.pdf');
    expect(
      (await call('ali', 'PATCH', url, { rows: [{ documentId: elsewhere.id, values: {} }] }))
        .status,
    ).toBe(404);
  });

  it('ayrıntılar: öznitelikler, işaretleme ve Issue sayıları, düzenleme yetkisi', async () => {
    const d = (await call('deniz', 'GET', `/documents/${mine.id}/details`)).body as DocumentDetails;
    expect(d.path.map((p) => p.name)).toEqual(['Proje Dosyaları', 'Paftalar']);
    expect(d.attributes.map((a) => [a.name, a.required, a.value])).toEqual([
      ['Disiplin', true, 'ELK'],
      ['Not', false, null],
    ]);
    expect(d.markups).toEqual({ published: 0, unpublished: 0 });
    expect(d.issues).toEqual({});
    expect(d.canEditAttributes).toBe(false);
    expect(
      (await call('veli', 'GET', `/documents/${mine.id}/details`)).body.canEditAttributes,
    ).toBe(true);
    expect((await call('bora', 'GET', `/documents/${mine.id}/details`)).status).toBe(404);
  });

  it('değeri olan öznitelik silinmez; olmayan silinir', async () => {
    expect((await call('admin', 'DELETE', `/file-attributes/${attrs.Disiplin?.id}`)).status).toBe(
      409,
    );
    expect(
      (await call('admin', 'DELETE', `/file-attributes/${attrs['Revizyon tarihi']?.id}`)).status,
    ).toBe(204);
  });

  it('değeri olan projenin silinmesi engellenmez (öznitelik FK cascade)', async () => {
    expect(
      await db.versionAttributeValue.count({ where: { attribute: { projectId: project.id } } }),
    ).toBeGreaterThan(0);
    await db.project.delete({ where: { id: project.id } });
    expect(await db.fileAttribute.count({ where: { projectId: project.id } })).toBe(0);
  });
});
