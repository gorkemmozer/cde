// Klasör yetkileri paneli ve yetki raporu (ADR 0010, dilim 1.7b) – gerçek PostgreSQL ile.
import { randomUUID } from 'node:crypto';
import type { FolderPermissions, PermissionReport, Project } from '@cde/shared';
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

type Who = 'creator' | 'editor' | 'viewer' | 'newbie' | 'outsider';
const persona = (who: Who) => ({
  sub: `fp-${run}-${who}`,
  preferred_username: `${who}-${run}`,
  name: `${who} ${run}`,
  email: `${who}-${run}@fp.test`,
  realm_access: { roles: who === 'creator' ? ['project-creator'] : [] },
});

async function call(
  who: Who,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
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
let statik: string;
let celik: string;
let companyId: string;
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';
const panel = async (who: Who, folderId: string) =>
  call(who, 'GET', `/folders/${folderId}/permissions`) as Promise<{
    status: number;
    body: FolderPermissions;
  }>;
const set = (
  who: Who,
  folderId: string,
  principalType: string,
  principalId: string,
  level: string,
) => call(who, 'PUT', `/folders/${folderId}/permissions`, { principalType, principalId, level });
const rowOf = (p: FolderPermissions, principalId: string) =>
  p.rows.find((r) => r.principalId === principalId);

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['creator', 'editor', 'viewer', 'newbie', 'outsider'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('creator', 'POST', '/projects', { name: 'Yetki', code: `FP-${run}` })).body;
  const add = (who: Who, rootLevel?: string) =>
    call('creator', 'POST', `/projects/${project.id}/members`, {
      email: `${who}-${run}@fp.test`,
      ...(rootLevel && { rootLevel }),
    });
  await add('editor', 'edit');
  await add('viewer', 'download');
  await add('newbie');
  statik = (
    await call('creator', 'POST', '/folders', { parentId: project.rootFolderId, name: 'Statik' })
  ).body.id;
  celik = (await call('creator', 'POST', '/folders', { parentId: statik, name: 'Çelik' })).body.id;
  companyId = (await call('creator', 'POST', '/companies', { name: `FP Firma ${run}` })).body.id;
});

afterAll(async () => {
  const ids = Object.values(userId);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.company.deleteMany({ where: { name: { endsWith: run } } });
  await app.close();
  await infra.close();
});

describe('klasör yetkileri paneli', () => {
  it('yalnızca "Yönet" seviyesi görür: Düzenle 403, üye olmayan 404', async () => {
    expect((await panel('editor', project.rootFolderId)).status).toBe(403);
    expect((await panel('outsider', project.rootFolderId)).status).toBe(404);
    const p = await panel('creator', project.rootFolderId);
    expect(p.status).toBe(200);
    expect(rowOf(p.body, id('editor'))).toMatchObject({
      name: `editor ${run}`,
      level: 'edit',
      ownLevel: 'edit',
      inheritedLevel: null,
    });
  });

  it('alt klasörde üstten gelen yetki "devralındı" olarak görünür', async () => {
    const p = await panel('creator', celik);
    expect(p.body.folder).toEqual({ id: celik, name: 'Çelik' });
    expect(rowOf(p.body, id('viewer'))).toMatchObject({
      level: 'download',
      ownLevel: null,
      inheritedLevel: 'download',
      inheritedFrom: { id: project.rootFolderId },
    });
  });

  it('alt klasörde yükseltilir; yetki o klasör ve altında geçerli olur', async () => {
    expect((await call('viewer', 'POST', '/folders', { parentId: celik, name: 'X' })).status).toBe(
      403,
    );
    const res = await set('creator', statik, 'member', id('viewer'), 'upload');
    expect(res.status).toBe(200);
    expect(rowOf(res.body, id('viewer'))).toMatchObject({
      level: 'upload',
      ownLevel: 'upload',
      inheritedLevel: 'download',
    });
    expect((await call('viewer', 'POST', '/folders', { parentId: celik, name: 'X' })).status).toBe(
      201,
    );
    expect(
      (await call('viewer', 'POST', '/folders', { parentId: project.rootFolderId, name: 'Y' }))
        .status,
    ).toBe(403);
  });

  it('alt klasörde devralınandan düşük yetki verilemez', async () => {
    const res = await set('creator', celik, 'member', id('viewer'), 'view');
    expect(res).toMatchObject({ status: 400, body: { error: 'below_inherited' } });
    expect(res.body.message).toContain('Create + upload');
  });

  it('geçersiz hedef reddedilir: üye olmayan kişi, olmayan rol, "Erişim yok", bozuk kimlik', async () => {
    expect((await set('creator', statik, 'member', id('outsider'), 'view')).body.error).toBe(
      'invalid_principal',
    );
    expect((await set('creator', statik, 'role', randomUUID(), 'view')).body.error).toBe(
      'invalid_principal',
    );
    expect((await set('creator', statik, 'member', id('viewer'), 'none')).status).toBe(400);
    expect((await set('creator', statik, 'member', 'all', 'view')).status).toBe(400);
    expect((await set('creator', statik, 'all', randomUUID(), 'view')).status).toBe(400);
  });

  it('"Yönet" verilen üye o klasörde yetki yönetir, üstünde yönetemez', async () => {
    await set('creator', statik, 'member', id('editor'), 'manage');
    expect((await panel('editor', celik)).status).toBe(200);
    expect((await set('editor', statik, 'company', companyId, 'view')).status).toBe(200);
    expect((await panel('editor', project.rootFolderId)).status).toBe(403);
    expect((await set('editor', project.rootFolderId, 'all', 'all', 'view')).status).toBe(403);
  });

  it('"Tüm üyeler" girdisi yetkisiz üyeye klasörü açar; silinince kapanır', async () => {
    expect((await call('newbie', 'GET', `/folders/${statik}`)).status).toBe(404);
    const res = await set('creator', statik, 'all', 'all', 'view');
    expect(rowOf(res.body, 'all')).toMatchObject({ name: 'All members', level: 'view' });
    expect(res.body.rows[0]?.principalType).toBe('all');
    expect((await call('newbie', 'GET', `/folders/${statik}`)).status).toBe(200);

    const del = await call('creator', 'DELETE', `/folders/${statik}/permissions/all/all`);
    expect(del.status).toBe(200);
    expect(rowOf(del.body, 'all')).toBeUndefined();
    expect((await call('newbie', 'GET', `/folders/${statik}`)).status).toBe(404);
    expect((await call('creator', 'DELETE', `/folders/${statik}/permissions/all/all`)).status).toBe(
      404,
    );
  });

  it('yalnızca bu klasörün girdisi silinir; devralınan kalır', async () => {
    const del = await call(
      'creator',
      'DELETE',
      `/folders/${statik}/permissions/member/${id('viewer')}`,
    );
    expect(rowOf(del.body, id('viewer'))).toMatchObject({ level: 'download', ownLevel: null });
    expect(
      (await call('creator', 'DELETE', `/folders/${celik}/permissions/member/${id('viewer')}`))
        .status,
    ).toBe(404);
  });

  it('değişiklikler işlem kaydına yazılır', async () => {
    const actions = (
      await db.auditLog.findMany({ where: { projectId: project.id }, select: { action: true } })
    ).map((l) => l.action);
    expect(actions).toEqual(
      expect.arrayContaining(['folder.permission.set', 'folder.permission.remove']),
    );
  });
});

describe('yetki raporu', () => {
  it('yalnızca proje yöneticisi alır', async () => {
    expect((await call('editor', 'GET', `/projects/${project.id}/permission-report`)).status).toBe(
      403,
    );
    expect(
      (await call('outsider', 'GET', `/projects/${project.id}/permission-report`)).status,
    ).toBe(404);
  });

  it('her klasörde her üyenin etkin seviyesi, ağaç sırasıyla', async () => {
    await set('creator', celik, 'company', companyId, 'edit');
    await call('creator', 'PATCH', `/projects/${project.id}/members/${id('newbie')}`, {
      companyId,
    });
    const { status, body } = (await call(
      'creator',
      'GET',
      `/projects/${project.id}/permission-report`,
    )) as {
      status: number;
      body: PermissionReport;
    };
    expect(status).toBe(200);
    expect(body.folders.map((f) => `${f.depth}:${f.name}`)).toEqual([
      '0:Proje Dosyaları',
      '1:Statik',
      '2:Çelik',
      '3:X',
    ]);
    const col = (who: Who) => body.members.findIndex((m) => m.userId === id(who));
    const levelsOf = (who: Who) => body.levels.map((row) => row[col(who)]);
    expect(levelsOf('creator')).toEqual(['manage', 'manage', 'manage', 'manage']);
    expect(levelsOf('editor')).toEqual(['edit', 'manage', 'manage', 'manage']);
    expect(levelsOf('viewer')).toEqual(['download', 'download', 'download', 'download']);
    expect(levelsOf('newbie')).toEqual(['none', 'view', 'edit', 'edit']);
    expect(body.members[col('newbie')]).toMatchObject({
      company: `FP Firma ${run}`,
      isAdmin: false,
    });
  });
});
