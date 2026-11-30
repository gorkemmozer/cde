// Proje, üye ve klasör API'leri – gerçek PostgreSQL ile yetki sınırları.
import { randomUUID } from 'node:crypto';
import { projectSchema, type Project } from '@cde/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createInfraDeps } from './infra/deps.js';
import { ROOT_FOLDER_NAME } from './routes/projects.js';
import { AUDIENCE, createTestKeys, ISSUER } from './test/helpers.js';

const infra = createInfraDeps(loadConfig());
const db = infra.prisma;
const run = randomUUID().slice(0, 8);
let keys: Awaited<ReturnType<typeof createTestKeys>>;
let app: ReturnType<typeof buildApp>;

type Who = 'creator' | 'editor' | 'viewer' | 'outsider';
const persona = (who: Who) => ({
  sub: `int-${run}-${who}`,
  preferred_username: `${who}-${run}`,
  email: `${who}-${run}@int.test`,
  realm_access: { roles: who === 'creator' ? ['project-creator'] : [] },
});

async function call(
  who: Who,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  payload?: object,
) {
  const token = await keys.sign(persona(who));
  const res = await app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${token}` },
    ...(payload ? { payload: payload as Record<string, unknown> } : {}),
  });
  return { status: res.statusCode, body: res.body ? res.json() : undefined };
}

let project: Project;
const userId: Partial<Record<Who, string>> = {};
const idOf = (who: Who) => {
  const id = userId[who];
  if (!id) throw new Error(`${who} kullanıcısı yok`);
  return id;
};

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  // Kullanıcılar bir kez giriş yapmış olmalı (üye eklemek e-postayla kullanıcı bulmayı gerektirir)
  for (const who of ['creator', 'editor', 'viewer', 'outsider'] as const) {
    userId[who] = (await call(who, 'GET', '/me')).body.id;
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

describe('projeler', () => {
  it('project-creator rolü olmayan proje açamaz', async () => {
    expect(
      (await call('editor', 'POST', '/projects', { name: 'X', code: `X-${run}` })).status,
    ).toBe(403);
  });

  it('geçersiz kod reddedilir', async () => {
    const res = await call('creator', 'POST', '/projects', { name: 'X', code: 'a b!' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Kod/);
  });

  it('proje açan yönetici olur, kök klasör oluşur, kod büyük harfe çevrilir', async () => {
    const res = await call('creator', 'POST', '/projects', {
      name: 'Bulgari Bar',
      code: `blg-${run}`,
    });
    expect(res.status).toBe(201);
    project = projectSchema.parse(res.body);
    expect(project).toMatchObject({ code: `BLG-${run.toUpperCase()}`, myRole: 'admin' });
    const root = await db.folder.findUniqueOrThrow({ where: { id: project.rootFolderId } });
    expect(root).toMatchObject({ parentId: null, name: ROOT_FOLDER_NAME, projectId: project.id });
  });

  it('aynı kod ikinci kez kullanılamaz', async () => {
    expect(
      (await call('creator', 'POST', '/projects', { name: 'Y', code: project.code })).status,
    ).toBe(409);
  });

  it('proje listesi yalnızca üye olunan projeleri içerir', async () => {
    const mine = (await call('creator', 'GET', '/projects')).body as Project[];
    expect(mine.map((p) => p.id)).toContain(project.id);
    const others = (await call('outsider', 'GET', '/projects')).body as Project[];
    expect(others.map((p) => p.id)).not.toContain(project.id);
  });

  it('üye olmayan için proje 404 (varlığı sızmaz); geçersiz id 400', async () => {
    expect((await call('outsider', 'GET', `/projects/${project.id}`)).status).toBe(404);
    expect((await call('outsider', 'GET', `/projects/${randomUUID()}`)).status).toBe(404);
    expect((await call('outsider', 'GET', '/projects/abc')).status).toBe(400);
  });
});

describe('üyeler', () => {
  it('yönetici e-postayla üye ekler; büyük/küçük harf fark etmez', async () => {
    const e = await call('creator', 'POST', `/projects/${project.id}/members`, {
      email: `EDITOR-${run}@int.test`,
      role: 'editor',
    });
    expect(e.status).toBe(201);
    expect(e.body).toMatchObject({ userId: userId.editor, role: 'editor' });
    const v = await call('creator', 'POST', `/projects/${project.id}/members`, {
      email: `viewer-${run}@int.test`,
      role: 'viewer',
    });
    expect(v.status).toBe(201);
  });

  it('hiç giriş yapmamış kullanıcı eklenemez; aynı üye iki kez eklenemez', async () => {
    const r1 = await call('creator', 'POST', `/projects/${project.id}/members`, {
      email: `yok-${run}@int.test`,
      role: 'viewer',
    });
    expect(r1).toMatchObject({ status: 404, body: { error: 'user_not_found' } });
    const r2 = await call('creator', 'POST', `/projects/${project.id}/members`, {
      email: `viewer-${run}@int.test`,
      role: 'viewer',
    });
    expect(r2.status).toBe(409);
  });

  it('düzenleyici üye ekleyemez; görüntüleyici üyeleri görebilir; üye olmayan göremez', async () => {
    expect(
      (
        await call('editor', 'POST', `/projects/${project.id}/members`, {
          email: `outsider-${run}@int.test`,
          role: 'viewer',
        })
      ).status,
    ).toBe(403);
    const list = await call('viewer', 'GET', `/projects/${project.id}/members`);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(3);
    expect((await call('outsider', 'GET', `/projects/${project.id}/members`)).status).toBe(404);
  });

  it('son yönetici rolünü düşüremez ve çıkarılamaz', async () => {
    const demote = await call(
      'creator',
      'PATCH',
      `/projects/${project.id}/members/${userId.creator}`,
      { role: 'editor' },
    );
    expect(demote).toMatchObject({ status: 409, body: { error: 'last_admin' } });
    const remove = await call(
      'creator',
      'DELETE',
      `/projects/${project.id}/members/${userId.creator}`,
    );
    expect(remove.status).toBe(409);
  });

  it('rol değiştirilebilir; çıkarılan üye erişimini kaybeder', async () => {
    const up = await call('creator', 'PATCH', `/projects/${project.id}/members/${userId.viewer}`, {
      role: 'editor',
    });
    expect(up.body).toMatchObject({ role: 'editor' });
    await call('creator', 'PATCH', `/projects/${project.id}/members/${userId.viewer}`, {
      role: 'viewer',
    });

    await call('creator', 'POST', `/projects/${project.id}/members`, {
      email: `outsider-${run}@int.test`,
      role: 'viewer',
    });
    expect((await call('outsider', 'GET', `/projects/${project.id}`)).status).toBe(200);
    expect(
      (await call('creator', 'DELETE', `/projects/${project.id}/members/${userId.outsider}`))
        .status,
    ).toBe(204);
    expect((await call('outsider', 'GET', `/projects/${project.id}`)).status).toBe(404);
  });
});

describe('klasörler', () => {
  let mimariId: string;

  it('kök klasör içeriği ve yol', async () => {
    const res = await call('viewer', 'GET', `/folders/${project.rootFolderId}`);
    expect(res.status).toBe(200);
    expect(res.body.path).toEqual([{ id: project.rootFolderId, name: ROOT_FOLDER_NAME }]);
    expect(res.body.folder.myRole).toBe('viewer');
  });

  it('görüntüleyici klasör açamaz; düzenleyici açabilir', async () => {
    expect(
      (await call('viewer', 'POST', '/folders', { parentId: project.rootFolderId, name: 'Mimari' }))
        .status,
    ).toBe(403);
    const res = await call('editor', 'POST', '/folders', {
      parentId: project.rootFolderId,
      name: 'Mimari',
    });
    expect(res.status).toBe(201);
    mimariId = res.body.id;
  });

  it('aynı klasörde aynı ad ve geçersiz karakter reddedilir', async () => {
    expect(
      (await call('editor', 'POST', '/folders', { parentId: project.rootFolderId, name: 'Mimari' }))
        .status,
    ).toBe(409);
    const bad = await call('editor', 'POST', '/folders', {
      parentId: project.rootFolderId,
      name: 'a/b',
    });
    expect(bad.status).toBe(400);
  });

  it('alt klasörde yol kökten itibaren döner', async () => {
    const sub = await call('editor', 'POST', '/folders', { parentId: mimariId, name: 'Paftalar' });
    const res = await call('viewer', 'GET', `/folders/${sub.body.id}`);
    expect(res.body.path.map((p: { name: string }) => p.name)).toEqual([
      ROOT_FOLDER_NAME,
      'Mimari',
      'Paftalar',
    ]);
  });

  it('klasörler Türkçe alfabeye göre sıralanır', async () => {
    for (const name of ['Paftalar', 'Çelik', 'Betonarme']) {
      await call('editor', 'POST', '/folders', { parentId: mimariId, name });
    }
    const res = await call('editor', 'GET', `/folders/${mimariId}`);
    const names = (res.body.folders as { name: string }[]).map((f) => f.name);
    expect(names.filter((n) => ['Paftalar', 'Çelik', 'Betonarme'].includes(n))).toEqual([
      'Betonarme',
      'Çelik',
      'Paftalar',
    ]);
  });

  it('üye olmayan klasörü göremez (404)', async () => {
    expect((await call('outsider', 'GET', `/folders/${mimariId}`)).status).toBe(404);
    expect(
      (await call('outsider', 'POST', '/folders', { parentId: mimariId, name: 'Z' })).status,
    ).toBe(404);
  });

  it('klasör yetkisi görüntüleyiciyi o klasör ve altında yükseltir, başka yerde değil', async () => {
    await db.folderGrant.create({
      data: { folderId: mimariId, userId: idOf('viewer'), role: 'editor' },
    });
    const root = await call('viewer', 'GET', `/folders/${project.rootFolderId}`);
    expect(root.body.folders.find((f: { id: string }) => f.id === mimariId).myRole).toBe('editor');

    expect(
      (
        await call('viewer', 'POST', '/folders', {
          parentId: mimariId,
          name: 'Görüntüleyici Klasörü',
        })
      ).status,
    ).toBe(201);
    expect(
      (await call('viewer', 'POST', '/folders', { parentId: project.rootFolderId, name: 'Yasak' }))
        .status,
    ).toBe(403);
  });

  it('üyelikten çıkarılınca klasör yetkisi de geçersiz olur', async () => {
    await call('creator', 'DELETE', `/projects/${project.id}/members/${userId.viewer}`);
    expect((await call('viewer', 'GET', `/folders/${mimariId}`)).status).toBe(404);
    expect(await db.folderGrant.count({ where: { userId: idOf('viewer') } })).toBe(0);
  });
});

describe('arşivleme', () => {
  it('yalnızca yönetici arşivler; arşivlenen proje listeden ve erişimden kalkar', async () => {
    const res = await call('creator', 'POST', '/projects', { name: 'Arşiv', code: `ARS-${run}` });
    const id = res.body.id as string;
    await call('creator', 'POST', `/projects/${id}/members`, {
      email: `editor-${run}@int.test`,
      role: 'editor',
    });
    expect((await call('editor', 'DELETE', `/projects/${id}`)).status).toBe(403);

    expect((await call('creator', 'DELETE', `/projects/${id}`)).status).toBe(204);
    expect((await call('creator', 'GET', `/projects/${id}`)).status).toBe(404);
    const list = (await call('creator', 'GET', '/projects')).body as Project[];
    expect(list.map((p) => p.id)).not.toContain(id);
    expect((await call('creator', 'GET', `/folders/${res.body.rootFolderId}`)).status).toBe(404);
    // Veri silinmez
    expect(await db.project.count({ where: { id, archivedAt: { not: null } } })).toBe(1);
  });
});

describe('işlem kaydı', () => {
  it('proje, üye ve klasör işlemleri kaydedilir', async () => {
    const logs = await db.auditLog.findMany({
      where: { projectId: project.id },
      select: { action: true },
    });
    const actions = new Set(logs.map((l) => l.action));
    for (const a of [
      'project.create',
      'member.add',
      'member.role',
      'member.remove',
      'folder.create',
    ]) {
      expect(actions).toContain(a);
    }
  });
});
