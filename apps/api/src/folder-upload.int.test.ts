// Klasör yükleme için klasör ağacı oluşturma (dilim 1.7d) – gerçek PostgreSQL ile.
import { randomUUID } from 'node:crypto';
import type { Project } from '@cde/shared';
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
type Who = 'admin' | 'editor' | 'viewer' | 'outsider';
const userId: Partial<Record<Who, string>> = {};

async function call(who: Who, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) {
  const token = await keys.sign({
    sub: `fu-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    email: `${who}-${run}@fu.test`,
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

let project: Project;
const tree = (who: Who, paths: string[][], folderId = project.rootFolderId) =>
  call(who, 'POST', `/folders/${folderId}/tree`, { paths });
const childNames = async (folderId: string) =>
  ((await call('admin', 'GET', `/folders/${folderId}`)).body.folders as { name: string }[]).map(
    (f) => f.name,
  );

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'editor', 'viewer', 'outsider'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (
    await call('admin', 'POST', '/projects', { name: 'Klasör yükleme', code: `FU-${run}` })
  ).body;
  for (const [who, rootLevel] of [
    ['editor', 'upload'],
    ['viewer', 'download'],
  ] as const)
    await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `${who}-${run}@fu.test`,
      rootLevel,
    });
});

afterAll(async () => {
  const ids = Object.values(userId);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await infra.close();
});

describe('klasör ağacı', () => {
  it('Oluştur + Yükle gerekir; üye olmayan 404; geçersiz ad 400', async () => {
    expect((await tree('viewer', [['A']])).status).toBe(403);
    expect((await tree('outsider', [['A']])).status).toBe(404);
    expect((await tree('editor', [['a/b']])).status).toBe(400);
    expect((await tree('editor', [])).status).toBe(400);
  });

  it('eksik klasörler ara klasörlerle birlikte oluşur; tekrar çağrı aynı klasörleri döndürür', async () => {
    const first = await tree('editor', [
      ['Statik', 'Çelik', 'Detay'],
      ['Statik', 'Beton'],
      ['Mimari'],
    ]);
    expect(first.status).toBe(200);
    const byPath = new Map(
      (first.body.folders as { path: string[]; id: string; created: boolean }[]).map((f) => [
        f.path.join('/'),
        f,
      ]),
    );
    expect([...byPath.keys()].sort()).toEqual(
      ['Mimari', 'Statik', 'Statik/Beton', 'Statik/Çelik', 'Statik/Çelik/Detay'].sort(),
    );
    expect([...byPath.values()].every((f) => f.created)).toBe(true);
    expect(await childNames(byPath.get('Statik')?.id ?? '')).toEqual(['Beton', 'Çelik']);

    const again = await tree('editor', [
      ['Statik', 'Çelik', 'Detay'],
      ['Statik', 'Yeni'],
    ]);
    const againBy = new Map(
      (again.body.folders as { path: string[]; id: string; created: boolean }[]).map((f) => [
        f.path.join('/'),
        f,
      ]),
    );
    expect(againBy.get('Statik/Çelik/Detay')).toMatchObject({
      id: byPath.get('Statik/Çelik/Detay')?.id,
      created: false,
    });
    expect(againBy.get('Statik/Yeni')?.created).toBe(true);
  });

  it('silinmiş aynı adlı klasör 409 verir ve hiçbir klasör oluşmaz', async () => {
    const mimari = (await tree('editor', [['Mimari']])).body.folders[0].id as string;
    expect((await call('admin', 'DELETE', `/folders/${mimari}`)).status).toBe(204);
    const res = await tree('editor', [['Aaa İlk'], ['Mimari', 'Kat']]);
    expect(res.status).toBe(409);
    expect(res.body.message).toContain('in deleted items');
    expect(await childNames(project.rootFolderId)).not.toContain('Aaa İlk');
  });

  it('eşzamanlı iki istek aynı klasörleri paylaşır (çift klasör oluşmaz)', async () => {
    const [a, b] = await Promise.all([
      tree('editor', [['Eşzamanlı', 'Alt']]),
      tree('admin', [['Eşzamanlı', 'Alt']]),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const id = (r: typeof a) =>
      (r.body.folders as { path: string[]; id: string }[]).find((f) => f.path.length === 2)?.id;
    expect(id(a)).toBe(id(b));
    expect((await childNames(project.rootFolderId)).filter((n) => n === 'Eşzamanlı')).toHaveLength(
      1,
    );
  });

  it('oluşturulan klasörler işlem kaydına yazılır', async () => {
    const n = await db.auditLog.count({
      where: {
        projectId: project.id,
        action: 'folder.create',
        data: { path: ['via'], equals: 'folder-upload' },
      },
    });
    expect(n).toBeGreaterThanOrEqual(7);
  });
});
