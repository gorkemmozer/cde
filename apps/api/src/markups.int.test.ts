// 2B işaretlemeler (dilim 2.5a) – gerçek PostgreSQL ve S3 ile.
import { randomUUID } from 'node:crypto';
import type { DocumentItem, Markup, MarkupList, Project } from '@cde/shared';
import { DEFAULT_MARKUP_STYLE } from '@cde/shared';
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

// ali: view, can: upload, deniz: edit, bora: klasörü görmez; admin proje yöneticisi
type Who = 'admin' | 'ali' | 'can' | 'deniz' | 'bora';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';

async function call(
  who: Who,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  payload?: object,
) {
  const token = await keys.sign({
    sub: `mk-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: `${who}-${run}@mk.test`,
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

async function upload(folderId: string, fileName: string): Promise<DocumentItem> {
  const data = Buffer.from(`%PDF-1.4 ${randomUUID()}`);
  const start = await call('admin', 'POST', `/folders/${folderId}/uploads`, {
    fileName,
    sizeBytes: data.length,
  });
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

const rect = (over: Record<string, unknown> = {}) => ({
  page: 1,
  shape: {
    kind: 'rect',
    points: [
      [0.1, 0.2],
      [0.3, 0.4],
    ],
  },
  style: DEFAULT_MARKUP_STYLE,
  ...over,
});

const list = async (who: Who, versionId: string) =>
  call(who, 'GET', `/versions/${versionId}/markups`) as Promise<{
    status: number;
    body: MarkupList;
  }>;
const ids = (l: MarkupList) => l.items.map((m) => m.id);

let project: Project;
let folderId: string;
let pafta: DocumentItem;
let v1: string;
let aliDraft: Markup;
let canPublished: Markup;

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'ali', 'can', 'deniz', 'bora'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'İşaretleme', code: `MK-${run}` }))
    .body;
  for (const who of ['ali', 'can', 'deniz', 'bora'] as const)
    await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `${who}-${run}@mk.test`,
    });
  folderId = (
    await call('admin', 'POST', '/folders', { parentId: project.rootFolderId, name: 'Paftalar' })
  ).body.id;
  const levels = { ali: 'view', can: 'upload', deniz: 'edit' } as const;
  for (const [who, level] of Object.entries(levels))
    await call('admin', 'PUT', `/folders/${folderId}/permissions`, {
      principalType: 'member',
      principalId: id(who as Who),
      level,
    });
  pafta = await upload(folderId, 'A-101.pdf');
  v1 = pafta.latestVersion.id;
});

afterAll(async () => {
  await db.project.delete({ where: { id: project.id } }).catch(() => undefined);
  await app?.close();
  await infra.close();
});

describe('işaretleme oluşturma ve görünürlük', () => {
  it('view seviyesi işaretleme oluşturur; yayımlanmamış başlar ve yalnızca o görür', async () => {
    const res = await call('ali', 'POST', `/versions/${v1}/markups`, rect());
    expect(res.status).toBe(201);
    aliDraft = res.body;
    expect(aliDraft).toMatchObject({
      versionId: v1,
      page: 1,
      published: false,
      createdBy: { id: id('ali') },
      can: { edit: true, delete: true, publish: false, unpublish: false },
    });
    expect(ids((await list('ali', v1)).body)).toEqual([aliDraft.id]);
    expect((await list('ali', v1)).body.canCreate).toBe(true);
    // Başkasının taslağını yönetici dahil kimse görmez
    for (const who of ['can', 'deniz', 'admin'] as const) {
      expect(ids((await list(who, v1)).body)).not.toContain(aliDraft.id);
      expect(
        (await call(who, 'PATCH', `/markups/${aliDraft.id}`, { published: true })).status,
      ).toBe(404);
    }
    const log = await db.auditLog.findFirst({
      where: { entityId: aliDraft.id, action: 'markup.create' },
    });
    expect(log?.actorId).toBe(id('ali'));
  });

  it('klasörü görmeyen sürüme ve işaretlemeye 404 alır', async () => {
    expect((await list('bora', v1)).status).toBe(404);
    expect((await call('bora', 'POST', `/versions/${v1}/markups`, rect())).status).toBe(404);
    expect((await call('bora', 'DELETE', `/markups/${aliDraft.id}`)).status).toBe(404);
  });

  it('view seviyesi yayımlayamaz, kendi taslağını düzenler', async () => {
    expect(
      (await call('ali', 'PATCH', `/markups/${aliDraft.id}`, { published: true })).status,
    ).toBe(403);
    const moved = await call('ali', 'PATCH', `/markups/${aliDraft.id}`, {
      shape: {
        kind: 'rect',
        points: [
          [0.5, 0.5],
          [0.6, 0.7],
        ],
      },
      style: { ...DEFAULT_MARKUP_STYLE, stroke: '#1971c2' },
    });
    expect(moved.status).toBe(200);
    expect(moved.body.shape.points[0]).toEqual([0.5, 0.5]);
    expect(moved.body.style.stroke).toBe('#1971c2');
    // Türü değiştirilemez
    const kind = await call('ali', 'PATCH', `/markups/${aliDraft.id}`, {
      shape: {
        kind: 'line',
        points: [
          [0, 0],
          [1, 1],
        ],
      },
    });
    expect(kind.status).toBe(400);
  });

  it('geçersiz şekil ve boş güncelleme reddedilir', async () => {
    const bad = rect({ shape: { kind: 'text', points: [[0, 0]], text: 'x' } });
    expect((await call('ali', 'POST', `/versions/${v1}/markups`, bad)).status).toBe(400);
    expect((await call('ali', 'PATCH', `/markups/${aliDraft.id}`, {})).status).toBe(400);
  });

  it('upload seviyesi yayımlar; yayımlanmışı herkes görür ama yalnızca edit+ değiştirir', async () => {
    const created = await call(
      'can',
      'POST',
      `/versions/${v1}/markups`,
      rect({
        page: 2,
        shape: {
          kind: 'text',
          points: [
            [0.1, 0.1],
            [0.3, 0.15],
          ],
          text: 'Kapı genişliği?',
        },
      }),
    );
    expect(created.body.can.publish).toBe(true);
    const pub = await call('can', 'PATCH', `/markups/${created.body.id}`, { published: true });
    expect(pub.status).toBe(200);
    canPublished = pub.body;
    expect(canPublished.can).toMatchObject({ edit: true, unpublish: true, publish: false });

    const seenByAli = (await list('ali', v1)).body.items.find((m) => m.id === canPublished.id);
    expect(seenByAli?.can).toEqual({
      edit: false,
      delete: false,
      publish: false,
      unpublish: false,
    });
    expect(
      (await call('ali', 'PATCH', `/markups/${canPublished.id}`, { style: DEFAULT_MARKUP_STYLE }))
        .status,
    ).toBe(403);
    expect((await call('ali', 'DELETE', `/markups/${canPublished.id}`)).status).toBe(403);
    // Başkasının yayımlanmışını upload düzenleyemez (can kendi; deniz edit)
    const restyled = await call('deniz', 'PATCH', `/markups/${canPublished.id}`, {
      style: { ...DEFAULT_MARKUP_STYLE, width: 4 },
    });
    expect(restyled.status).toBe(200);
    expect(
      await db.auditLog.count({
        where: { entityId: canPublished.id, action: { in: ['markup.publish', 'markup.update'] } },
      }),
    ).toBe(2);
  });

  it('PDF olmayan dosyada işaretleme yapılamaz', async () => {
    const txt = await upload(folderId, 'notlar.txt');
    const v = txt.latestVersion.id;
    expect((await list('ali', v)).body.canCreate).toBe(false);
    const res = await call('ali', 'POST', `/versions/${v}/markups`, rect());
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('not_markable');
  });
});

describe('yeni sürüme aktarma', () => {
  let v2: string;

  it('yeni sürüm yüklenince işaretlemeler durumlarıyla kopyalanır, eskiler yerinde kalır', async () => {
    v2 = (await upload(folderId, 'A-101.pdf')).latestVersion.id;
    expect(v2).not.toBe(v1);
    const ali = (await list('ali', v2)).body.items;
    const draft = ali.find((m) => !m.published);
    expect(draft?.createdBy.id).toBe(id('ali'));
    expect(draft?.shape.points[0]).toEqual([0.5, 0.5]);
    expect(draft?.id).not.toBe(aliDraft.id);
    const pub = ali.find((m) => m.published);
    expect(pub?.style.width).toBe(4);
    expect(pub?.page).toBe(2);
    // Taslak kopyası da yalnızca sahibine görünür
    expect((await list('can', v2)).body.items.map((m) => m.published)).toEqual([true]);
    // v1'dekiler duruyor
    expect(ids((await list('ali', v1)).body)).toEqual([aliDraft.id, canPublished.id]);
    const source = await db.markup.findFirst({ where: { versionId: v2, published: true } });
    expect(source?.sourceId).toBe(canPublished.id);
  });

  it('"güncel yap" ile oluşan sürüm de bir önceki sürümün işaretlemelerini alır', async () => {
    // v2'ye özel işaretleme; v1'i güncel yapınca v3 = v1 dosyası + v2'nin işaretlemeleri
    const only = (
      await call('deniz', 'POST', `/versions/${v2}/markups`, {
        ...rect(),
        shape: {
          kind: 'cloud',
          points: [
            [0.2, 0.2],
            [0.4, 0.3],
          ],
        },
      })
    ).body;
    const made = await call('admin', 'POST', `/versions/${v1}/make-current`);
    expect(made.status).toBe(201);
    const v3 = made.body.latestVersion.id;
    const deniz = (await list('deniz', v3)).body.items;
    expect(deniz.map((m) => m.shape.kind).sort()).toEqual(['cloud', 'text']);
    expect(deniz.find((m) => m.shape.kind === 'cloud')?.id).not.toBe(only.id);
  });
});

describe('yayımdan kaldırma ve silme', () => {
  it('edit+ başkasının yayımlanmışını yayımdan kaldırır; sonra onu göremez', async () => {
    const res = await call('deniz', 'PATCH', `/markups/${canPublished.id}`, { published: false });
    expect(res.status).toBe(200);
    expect(ids((await list('deniz', v1)).body)).not.toContain(canPublished.id);
    expect(ids((await list('can', v1)).body)).toContain(canPublished.id);
    expect(
      await db.auditLog.count({ where: { entityId: canPublished.id, action: 'markup.unpublish' } }),
    ).toBe(1);
  });

  it('sahibi siler (204), kayıt düşer; silinen dosyanın işaretlemesine 404', async () => {
    expect((await call('ali', 'DELETE', `/markups/${aliDraft.id}`)).status).toBe(204);
    expect(await db.markup.findUnique({ where: { id: aliDraft.id } })).toBeNull();
    expect(
      await db.auditLog.count({ where: { entityId: aliDraft.id, action: 'markup.delete' } }),
    ).toBe(1);
    expect((await call('admin', 'DELETE', `/documents/${pafta.id}`)).status).toBe(204);
    expect((await list('can', v1)).status).toBe(404);
    expect((await call('can', 'DELETE', `/markups/${canPublished.id}`)).status).toBe(404);
  });
});

describe('işaretlemeden Issue (2.5b)', () => {
  let doc: DocumentItem;
  let v: string;
  let typeId: string;
  let draft: Markup;
  const issueBody = (markupIds: string[], over: Record<string, unknown> = {}) => ({
    title: 'Bulut içindeki kapı',
    typeId,
    placement: { kind: 'pdf', versionId: v, page: 1, x: 0.5, y: 0.5 },
    markupIds,
    ...over,
  });

  beforeAll(async () => {
    doc = await upload(folderId, 'B-201.pdf');
    v = doc.latestVersion.id;
    await call('admin', 'PUT', `/projects/${project.id}/tools/issues/permissions`, {
      principalType: 'all',
      principalId: 'all',
      level: 'full',
    });
    const cats = (await call('ali', 'GET', `/projects/${project.id}/issue-types`)).body as {
      types: { id: string }[];
    }[];
    typeId = cats[0]?.types[0]?.id ?? '';
    draft = (await call('ali', 'POST', `/versions/${v}/markups`, rect())).body;
  });

  it('başkasının ya da başka sayfanın işaretlemesi bağlanamaz', async () => {
    const other = (await call('can', 'POST', `/versions/${v}/markups`, rect())).body as Markup;
    const res = await call('ali', 'POST', `/projects/${project.id}/issues`, issueBody([other.id]));
    expect(res.status).toBe(400); // ali can'ın taslağını göremez
    const page2 = (await call('ali', 'POST', `/versions/${v}/markups`, rect({ page: 2 })))
      .body as Markup;
    const wrong = await call(
      'ali',
      'POST',
      `/projects/${project.id}/issues`,
      issueBody([page2.id]),
    );
    expect(wrong.status).toBe(400);
    const noPlacement = await call(
      'ali',
      'POST',
      `/projects/${project.id}/issues`,
      issueBody([draft.id], { placement: null }),
    );
    expect(noPlacement.status).toBe(400);
    // Başarısız denemeler hiçbir şeyi bağlamadı
    expect((await db.markup.findUnique({ where: { id: draft.id } }))?.issueId).toBeNull();
  });

  it('view seviyesi kendi taslağından Issue açar; işaretleme bağlanır ve yayımlanır', async () => {
    const res = await call('ali', 'POST', `/projects/${project.id}/issues`, issueBody([draft.id]));
    expect(res.status).toBe(201);
    const linked = (await list('ali', v)).body.items.find((m) => m.id === draft.id);
    expect(linked).toMatchObject({
      published: true,
      issue: { id: res.body.id, number: res.body.number, title: 'Bulut içindeki kapı' },
    });
    // Artık herkes görür
    expect(ids((await list('deniz', v)).body)).toContain(draft.id);
    const log = await db.auditLog.findFirst({
      where: { entityId: res.body.id, action: 'issue.create' },
    });
    expect(log?.data).toMatchObject({ markupIds: [draft.id] });
    // İkinci kez bağlanamaz
    const again = await call(
      'ali',
      'POST',
      `/projects/${project.id}/issues`,
      issueBody([draft.id]),
    );
    expect(again.status).toBe(409);
  });

  it('Issue aracı yetkisi olmayan işaretlemeyi görür ama bağlı Issue bilgisini görmez', async () => {
    await call('admin', 'DELETE', `/projects/${project.id}/tools/issues/permissions`, {
      principalType: 'all',
      principalId: 'all',
    }).catch(() => undefined);
    await db.toolPermission.deleteMany({ where: { projectId: project.id, tool: 'issues' } });
    const seen = (await list('deniz', v)).body.items.find((m) => m.id === draft.id);
    expect(seen?.published).toBe(true);
    expect(seen?.issue).toBeNull();
  });

  it('yeni sürüme aktarılan kopya Issue bağlantısını korur', async () => {
    const v2 = (await upload(folderId, 'B-201.pdf')).latestVersion.id;
    const copy = await db.markup.findFirst({ where: { versionId: v2, sourceId: draft.id } });
    expect(copy?.issueId).not.toBeNull();
    expect(copy?.published).toBe(true);
  });

  it('Issue silinince bağlı işaretleme gizlenir, geri yüklenince döner (2.6b)', async () => {
    const linked = await db.markup.findFirstOrThrow({ where: { id: draft.id } });
    const issueId = linked.issueId ?? '';
    const visible = async () =>
      ((await list('ali', v)).body.items as Markup[]).some((m) => m.id === draft.id);
    expect(await visible()).toBe(true);
    expect((await call('admin', 'POST', `/issues/${issueId}/delete`, {})).status).toBe(204);
    expect(await visible()).toBe(false);
    expect((await call('ali', 'PATCH', `/markups/${draft.id}`, { published: false })).status).toBe(
      404,
    );
    expect((await call('admin', 'POST', `/issues/${issueId}/restore`)).status).toBe(200);
    expect(await visible()).toBe(true);
  });
});
