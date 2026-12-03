// Sürüm bilgisi (dilim 2.9: karşılaştırma) – gerçek PostgreSQL ve S3 ile.
import { randomUUID } from 'node:crypto';
import type { DocumentItem, Project, VersionInfo } from '@cde/shared';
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

async function call(
  who: Who,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  payload?: object,
) {
  const token = await keys.sign({
    sub: `vr-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: `${who}-${run}@vr.test`,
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

let project: Project;
let folderId = '';

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'ali', 'veli'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Sürüm', code: `VR-${run}` })).body;
  for (const who of ['ali', 'veli'] as const)
    await call('admin', 'POST', `/projects/${project.id}/members`, {
      email: `${who}-${run}@vr.test`,
    });
  folderId = (
    await call('admin', 'POST', '/folders', { parentId: project.rootFolderId, name: 'Paftalar' })
  ).body.id;
  await call('admin', 'PUT', `/folders/${folderId}/permissions`, {
    principalType: 'member',
    principalId: userId.ali,
    level: 'view',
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

describe('GET /versions/:id', () => {
  it('dosyayı görene belge ve sürüm sayısı; görmeyene ve silinmişe 404', async () => {
    const v1 = await upload(folderId, 'A-101.pdf');
    const v2 = await upload(folderId, 'A-101.pdf');
    const r = await call('ali', 'GET', `/versions/${v1.latestVersion.id}`);
    expect(r.status).toBe(200);
    expect(r.body as VersionInfo).toMatchObject({
      document: { id: v1.id, name: 'A-101.pdf', folderId },
      version: { id: v1.latestVersion.id, number: 1 },
      versionCount: 2,
    });
    expect((await call('ali', 'GET', `/versions/${v2.latestVersion.id}`)).body.version.number).toBe(
      2,
    );
    expect((await call('veli', 'GET', `/versions/${v1.latestVersion.id}`)).status).toBe(404);
    await call('admin', 'DELETE', `/documents/${v1.id}`);
    expect((await call('ali', 'GET', `/versions/${v1.latestVersion.id}`)).status).toBe(404);
  });
});
