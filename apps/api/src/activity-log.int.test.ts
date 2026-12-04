// Proje işlem kaydı ve çıkarılan üyenin kilitleri (dilim 2.11a, ADR 0025) – gerçek PostgreSQL ve S3.
import { randomUUID } from 'node:crypto';
import type { ActivityLog, DocumentItem, Project } from '@cde/shared';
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

type Who = 'admin' | 'ali' | 'veli';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function call(who: Who, method: Method, url: string, payload?: object) {
  const token = await keys.sign({
    sub: `al-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: `${who}-${run}@al.test`,
    email_verified: true,
    realm_access: { roles: who === 'admin' ? ['project-creator'] : [] },
  });
  const res = await app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${token}` },
    ...(payload ? { payload: payload as Record<string, unknown> } : {}),
  });
  // CSV yanıtı metin olarak döner
  const json = String(res.headers['content-type']).includes('application/json');
  return {
    status: res.statusCode,
    body: json ? res.json() : res.body,
    headers: res.headers,
  };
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
let doc: DocumentItem;
const log = (who: Who, query = '') => call(who, 'GET', `/projects/${project.id}/activity${query}`);

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'ali', 'veli'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Kayıt', code: `AL-${run}` })).body;
  for (const who of ['ali', 'veli'] as const)
    await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `${who}-${run}@al.test`,
    });
  paftalar = (
    await call('admin', 'POST', '/folders', { parentId: project.rootFolderId, name: 'Paftalar' })
  ).body.id;
  await call('admin', 'PUT', `/folders/${paftalar}/permissions`, {
    principalType: 'member',
    principalId: id('ali'),
    level: 'edit',
  });
  doc = await upload('ali', paftalar, 'A-101.pdf');
  await call('ali', 'PATCH', `/documents/${doc.id}`, { name: 'A-102.pdf' });
});

afterAll(async () => {
  const ids = Object.values(userId);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await infra.close();
});

describe('işlem kaydı', () => {
  it('yalnızca proje yöneticisi görür; yeniden eskiye, etiket ve hedef adıyla', async () => {
    expect((await log('ali')).status).toBe(403);
    const res = await log('admin');
    expect(res.status).toBe(200);
    const body = res.body as ActivityLog;
    const rename = body.items.find((i) => i.action === 'document.rename');
    expect(rename).toMatchObject({
      label: 'Dosya yeniden adlandırıldı',
      category: 'files',
      target: 'A-102.pdf',
      details: '"A-101.pdf" → "A-102.pdf"',
      actor: { id: id('ali'), name: `ali ${run}` },
    });
    expect(body.items.find((i) => i.action === 'version.create')?.target).toBe('A-102.pdf · v1');
    expect(body.items.find((i) => i.action === 'folder.permission.set')).toMatchObject({
      category: 'permissions',
      target: 'Paftalar',
      details: 'Seviye: Düzenle',
    });
    expect(body.items.filter((i) => i.action === 'member.add').map((i) => i.target)).toEqual([
      `veli ${run}`,
      `ali ${run}`,
    ]);
    const ids = body.items.map((i) => BigInt(i.id));
    expect([...ids].sort((a, b) => (a > b ? -1 : 1))).toEqual(ids);
    expect(body.actors.map((a) => a.id).sort()).toEqual(
      [id('admin'), id('ali'), id('veli')].sort(),
    );
  });

  it('süzgeç: kişi, kategori, tarih; sayfalama imleçle', async () => {
    const byAli = (await log('admin', `?actors=${id('ali')}`)).body as ActivityLog;
    expect(byAli.items.every((i) => i.actor.id === id('ali'))).toBe(true);
    expect(byAli.items.length).toBeGreaterThan(0);
    const perms = (await log('admin', '?categories=permissions,members')).body as ActivityLog;
    expect(new Set(perms.items.map((i) => i.category))).toEqual(
      new Set(['permissions', 'members']),
    );
    expect((await log('admin', '?from=2000-01-01&to=2000-01-02')).body.items).toEqual([]);
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
    expect((await log('admin', `?from=${today}&to=${today}`)).body.items.length).toBeGreaterThan(0);
    expect((await log('admin', '?categories=yok')).status).toBe(400);

    // Sayfa sınırı 100: fazlası sonraki sayfada, tekrar etmeden
    await db.auditLog.createMany({
      data: Array.from({ length: 120 }, (_, i) => ({
        projectId: project.id,
        actorId: id('veli'),
        action: 'version.view',
        entityType: 'version',
        entityId: doc.latestVersion.id,
        data: { i },
      })),
    });
    const first = (await log('admin', `?actors=${id('veli')}`)).body as ActivityLog;
    expect(first.items).toHaveLength(100);
    expect(first.nextCursor).not.toBe(null);
    const second = (await log('admin', `?actors=${id('veli')}&cursor=${first.nextCursor}`))
      .body as ActivityLog;
    const veliTotal = await db.auditLog.count({
      where: { projectId: project.id, actorId: id('veli') },
    });
    expect(second.items).toHaveLength(veliTotal - 100);
    expect(second.nextCursor).toBe(null);
    const seen = new Set([...first.items, ...second.items].map((i) => i.id));
    expect(seen.size).toBe(veliTotal);
  });

  it('CSV: başlık, Türkçe etiket, formül nötrleme; dışa aktarma da kayda geçer', async () => {
    await db.auditLog.create({
      data: {
        projectId: project.id,
        actorId: id('ali'),
        action: 'folder.create',
        entityType: 'folder',
        entityId: randomUUID(),
        data: { name: '=HYPERLINK("x")' },
      },
    });
    const res = await call('admin', 'POST', `/projects/${project.id}/activity/export`, {
      categories: 'folders,files',
    });
    expect(res.status).toBe(200);
    expect(String(res.headers['content-type'])).toContain('text/csv');
    const csv = String(res.body);
    expect(csv.startsWith('\uFEFF"Tarih";"Kişi";"Kategori"')).toBe(true);
    expect(csv).toContain('"Dosyalar";"Dosya yeniden adlandırıldı";"A-102.pdf"');
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).not.toContain('Klasör yetkisi verildi');
    expect((await call('ali', 'POST', `/projects/${project.id}/activity/export`, {})).status).toBe(
      403,
    );
    expect(
      await db.auditLog.count({ where: { actorId: id('admin'), action: 'activity.export' } }),
    ).toBe(1);
  });
});

describe('çıkarılan üyenin kilitleri', () => {
  it('üye çıkarılınca kilitledikleri açılır ve kayda geçer', async () => {
    expect((await call('ali', 'PUT', `/documents/${doc.id}/lock`, { locked: true })).status).toBe(
      200,
    );
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).lockedById).toBe(
      id('ali'),
    );
    expect(
      (await call('admin', 'DELETE', `/projects/${project.id}/members/${id('ali')}`)).status,
    ).toBe(204);
    const row = await db.document.findUniqueOrThrow({ where: { id: doc.id } });
    expect([row.lockedById, row.lockedAt]).toEqual([null, null]);
    const body = (await log('admin', '?categories=files,members')).body as ActivityLog;
    expect(body.items.find((i) => i.action === 'document.unlock')).toMatchObject({
      target: 'A-102.pdf',
      details: 'Üye projeden çıkarıldığı için',
    });
    expect(body.items.find((i) => i.action === 'member.remove')?.details).toBe('1 kilit açıldı');
  });
});
