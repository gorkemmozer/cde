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
let companyId: string;
let roleIds: string[] = [];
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
  await db.company.deleteMany({ where: { name: { endsWith: run } } });
  await db.role.deleteMany({ where: { name: { endsWith: run } } });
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
    expect(res.body.message).toMatch(/Code: 2–20 characters/);
  });

  it('proje açan yönetici olur, kök klasör oluşur, kod büyük harfe çevrilir', async () => {
    const res = await call('creator', 'POST', '/projects', {
      name: 'Bulgari Bar',
      code: `blg-${run}`,
    });
    expect(res.status).toBe(201);
    project = projectSchema.parse(res.body);
    expect(project).toMatchObject({ code: `BLG-${run.toUpperCase()}`, isAdmin: true });
    const root = await db.folder.findUniqueOrThrow({ where: { id: project.rootFolderId } });
    expect(root).toMatchObject({ parentId: null, name: ROOT_FOLDER_NAME, projectId: project.id });
    // ADR 0010: yeni projede varsayılan klasör yetkisi yok (yönetici zaten her yerde Yönet)
    expect(await db.folderPermission.count({ where: { folderId: root.id } })).toBe(0);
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

describe('şirketler ve roller (kurum listesi)', () => {
  it('project-creator ekler, herkes listeler; ad tekrarlanamaz (Türkçe büyük/küçük harf)', async () => {
    const c = await call('creator', 'POST', '/companies', {
      name: `Yapı Çelik ${run}`,
      trade: 'Çelik',
    });
    expect(c.status).toBe(201);
    companyId = c.body.id;
    expect(
      (await call('creator', 'POST', '/companies', { name: `YAPI ÇELİK ${run}` })).status,
    ).toBe(409);
    expect((await call('editor', 'POST', '/companies', { name: `Başka ${run}` })).status).toBe(403);
    const list = (await call('viewer', 'GET', '/companies')).body as { id: string }[];
    expect(list.map((x) => x.id)).toContain(companyId);

    const r1 = await call('creator', 'POST', '/roles', { name: `Statik Mühendisi ${run}` });
    const r2 = await call('creator', 'POST', '/roles', { name: `Şantiye Şefi ${run}` });
    expect([r1.status, r2.status]).toEqual([201, 201]);
    roleIds = [r1.body.id, r2.body.id];
    expect((await call('editor', 'POST', '/roles', { name: `X ${run}` })).status).toBe(403);
    expect(
      ((await call('viewer', 'GET', '/roles')).body as { id: string }[]).map((x) => x.id),
    ).toEqual(expect.arrayContaining(roleIds));
  });
});

describe('üyeler', () => {
  it('yönetici e-postayla üye ekler: şirket, roller ve kök klasör seviyesiyle', async () => {
    const e = await call('creator', 'POST', `/projects/${project.id}/members`, {
      email: `EDITOR-${run}@int.test`,
      companyId,
      roleIds,
      rootLevel: 'edit',
    });
    expect(e.status).toBe(201);
    expect(e.body).toMatchObject({
      userId: userId.editor,
      isAdmin: false,
      company: { id: companyId },
    });
    expect(e.body.roles.map((r: { id: string }) => r.id).sort()).toEqual([...roleIds].sort());
    const v = await call('creator', 'POST', `/projects/${project.id}/members`, {
      email: `viewer-${run}@int.test`,
      rootLevel: 'download',
    });
    expect(v.status).toBe(201);
    expect(v.body).toMatchObject({ company: null, roles: [] });
  });

  it('olmayan şirket veya rol reddedilir', async () => {
    const bad = await call('creator', 'POST', `/projects/${project.id}/members`, {
      email: `outsider-${run}@int.test`,
      companyId: randomUUID(),
    });
    expect(bad).toMatchObject({ status: 400, body: { error: 'invalid_company' } });
    const badRole = await call(
      'creator',
      'PATCH',
      `/projects/${project.id}/members/${userId.viewer}`,
      {
        roleIds: [randomUUID()],
      },
    );
    expect(badRole).toMatchObject({ status: 400, body: { error: 'invalid_role' } });
  });

  it('hiç giriş yapmamış kullanıcı eklenemez; aynı üye iki kez eklenemez', async () => {
    const r1 = await call('creator', 'POST', `/projects/${project.id}/members`, {
      email: `yok-${run}@int.test`,
    });
    expect(r1).toMatchObject({ status: 404, body: { error: 'user_not_found' } });
    const r2 = await call('creator', 'POST', `/projects/${project.id}/members`, {
      email: `viewer-${run}@int.test`,
    });
    expect(r2.status).toBe(409);
  });

  it('yönetici olmayan üye ekleyemez; üyeler listeyi görebilir; üye olmayan göremez', async () => {
    expect(
      (
        await call('editor', 'POST', `/projects/${project.id}/members`, {
          email: `outsider-${run}@int.test`,
        })
      ).status,
    ).toBe(403);
    const list = await call('viewer', 'GET', `/projects/${project.id}/members`);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(3);
    expect((await call('outsider', 'GET', `/projects/${project.id}/members`)).status).toBe(404);
  });

  it('son yönetici yöneticilikten çıkarılamaz ve projeden çıkarılamaz', async () => {
    const demote = await call(
      'creator',
      'PATCH',
      `/projects/${project.id}/members/${userId.creator}`,
      { isAdmin: false },
    );
    expect(demote).toMatchObject({ status: 409, body: { error: 'last_admin' } });
    const remove = await call(
      'creator',
      'DELETE',
      `/projects/${project.id}/members/${userId.creator}`,
    );
    expect(remove.status).toBe(409);
    expect(
      (await call('creator', 'PATCH', `/projects/${project.id}/members/${userId.creator}`, {}))
        .status,
    ).toBe(400);
  });

  it('yöneticilik, şirket ve roller değiştirilebilir', async () => {
    const up = await call('creator', 'PATCH', `/projects/${project.id}/members/${userId.viewer}`, {
      isAdmin: true,
      companyId,
      roleIds: [roleIds[0]],
    });
    expect(up.body).toMatchObject({ isAdmin: true, company: { id: companyId } });
    expect(up.body.roles).toHaveLength(1);
    expect((await call('viewer', 'GET', `/projects/${project.id}`)).body.isAdmin).toBe(true);
    const down = await call(
      'creator',
      'PATCH',
      `/projects/${project.id}/members/${userId.viewer}`,
      {
        isAdmin: false,
        companyId: null,
        roleIds: [],
      },
    );
    expect(down.body).toMatchObject({ isAdmin: false, company: null, roles: [] });
  });

  it('yetki verilmeden eklenen üye projeyi görür ama hiçbir klasörü görmez (ADR 0010)', async () => {
    await call('creator', 'POST', `/projects/${project.id}/members`, {
      email: `outsider-${run}@int.test`,
    });
    expect((await call('outsider', 'GET', `/projects/${project.id}`)).status).toBe(200);
    expect((await call('outsider', 'GET', `/folders/${project.rootFolderId}`)).status).toBe(404);
  });

  it('çıkarılan üye erişimini ve kişisel klasör yetkilerini kaybeder', async () => {
    await db.folderPermission.create({
      data: {
        folderId: project.rootFolderId,
        principalType: 'member',
        principalId: idOf('outsider'),
        level: 'view',
      },
    });
    expect((await call('outsider', 'GET', `/folders/${project.rootFolderId}`)).status).toBe(200);
    expect(
      (await call('creator', 'DELETE', `/projects/${project.id}/members/${userId.outsider}`))
        .status,
    ).toBe(204);
    expect((await call('outsider', 'GET', `/projects/${project.id}`)).status).toBe(404);
    expect(
      await db.folderPermission.count({
        where: { principalType: 'member', principalId: idOf('outsider') },
      }),
    ).toBe(0);
  });
});

describe('klasörler', () => {
  let mimariId: string;

  it('kök klasör içeriği ve yol', async () => {
    const res = await call('viewer', 'GET', `/folders/${project.rootFolderId}`);
    expect(res.status).toBe(200);
    expect(res.body.path).toEqual([{ id: project.rootFolderId, name: ROOT_FOLDER_NAME }]);
    expect(res.body.folder.myLevel).toBe('download');
  });

  it('İndir seviyesi klasör açamaz; Düzenle açabilir', async () => {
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

  it('alt klasörde yetki yükseltilir: o klasör ve altında, başka yerde değil', async () => {
    await db.folderPermission.create({
      data: {
        folderId: mimariId,
        principalType: 'member',
        principalId: idOf('viewer'),
        level: 'upload',
      },
    });
    const root = await call('viewer', 'GET', `/folders/${project.rootFolderId}`);
    expect(root.body.folders.find((f: { id: string }) => f.id === mimariId).myLevel).toBe('upload');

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

  it('rol, şirket ve "tüm üyeler" girdileri uygulanır; görünmeyen klasör listede yok ve 404', async () => {
    // outsider: yetkisiz üye; yalnızca yolda kalan kök görünür, içeriği görünmez
    await call('creator', 'POST', `/projects/${project.id}/members`, {
      email: `outsider-${run}@int.test`,
    });
    const statik = await call('creator', 'POST', '/folders', {
      parentId: project.rootFolderId,
      name: 'Statik',
    });
    const gizli = await call('creator', 'POST', '/folders', {
      parentId: project.rootFolderId,
      name: 'Gizli',
    });
    await db.folderPermission.create({
      data: { folderId: statik.body.id, principalType: 'all', principalId: 'all', level: 'view' },
    });
    const root = await call('outsider', 'GET', `/folders/${project.rootFolderId}`);
    expect(root.status).toBe(200);
    expect(root.body.folder.myLevel).toBe('none');
    expect(root.body.documents).toEqual([]);
    expect(root.body.folders.map((f: { name: string }) => f.name)).toEqual(['Statik']);
    expect((await call('outsider', 'GET', `/folders/${gizli.body.id}`)).status).toBe(404);
    // Yolda kalan klasör görünür (404 değil) ama seviyesi olmadığı için yazamaz (403)
    expect(
      (await call('outsider', 'POST', '/folders', { parentId: project.rootFolderId, name: 'Q' }))
        .status,
    ).toBe(403);

    // Rol (editor'un rolü) ve şirket girdileri
    await db.folderPermission.createMany({
      data: [
        {
          folderId: gizli.body.id,
          principalType: 'role',
          principalId: roleIds[1] as string,
          level: 'manage',
        },
        {
          folderId: statik.body.id,
          principalType: 'company',
          principalId: companyId,
          level: 'manage',
        },
      ],
    });
    const asEditor = await call('editor', 'GET', `/folders/${project.rootFolderId}`);
    const levelOf = (name: string) =>
      asEditor.body.folders.find((f: { name: string }) => f.name === name).myLevel;
    expect([levelOf('Gizli'), levelOf('Statik'), levelOf('Mimari')]).toEqual([
      'manage',
      'manage',
      'edit',
    ]);
    // viewer'ın rolü ve şirketi yok: Gizli görünmez değil (kökte download) ama manage almaz
    const asViewer = await call('viewer', 'GET', `/folders/${gizli.body.id}`);
    expect(asViewer.body.folder.myLevel).toBe('download');
  });
});

describe('arşivleme', () => {
  it('yalnızca yönetici arşivler; arşivlenen proje listeden ve erişimden kalkar', async () => {
    const res = await call('creator', 'POST', '/projects', { name: 'Arşiv', code: `ARS-${run}` });
    const id = res.body.id as string;
    await call('creator', 'POST', `/projects/${id}/members`, {
      email: `editor-${run}@int.test`,
      rootLevel: 'edit',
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
      'member.update',
      'member.remove',
      'folder.create',
    ]) {
      expect(actions).toContain(a);
    }
  });
});
