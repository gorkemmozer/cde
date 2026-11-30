// Entegrasyon testi: gerçek PostgreSQL, Redis ve S3 gerekir (`pnpm infra:up`, `pnpm db:deploy`).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createInfraDeps } from './infra/deps.js';
import { AUDIENCE, createTestKeys, ISSUER } from './test/helpers.js';

const config = loadConfig();
const infra = createInfraDeps(config);
const sub = `int-test-${randomUUID()}`;
let keys: Awaited<ReturnType<typeof createTestKeys>>;
let app: ReturnType<typeof buildApp>;

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
});

afterAll(async () => {
  await infra.prisma.user.deleteMany({ where: { keycloakSub: sub } });
  await app.close();
  await infra.close();
});

describe('gerçek altyapıyla', () => {
  it('/health tüm bağımlılıkları ok raporlar', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.json()).toEqual({
      status: 'ok',
      service: 'api',
      version: expect.any(String),
      checks: {
        database: 'ok',
        redis: 'ok',
        [`s3:${config.S3_BUCKET_FILES}`]: 'ok',
        [`s3:${config.S3_BUCKET_DERIVATIVES}`]: 'ok',
      },
    });
  });

  it('/me ilk çağrıda kullanıcıyı oluşturur, sonra aynı kaydı günceller', async () => {
    const call = async (name: string) =>
      app.inject({
        method: 'GET',
        url: '/me',
        headers: { authorization: `Bearer ${await keys.sign({ sub, name })}` },
      });

    const first = (await call('İlk Ad')).json();
    const second = (await call('Yeni Ad')).json();

    expect(second.id).toBe(first.id);
    expect(second.name).toBe('Yeni Ad');
    const row = await infra.prisma.user.findUniqueOrThrow({ where: { keycloakSub: sub } });
    expect(row.lastSeenAt.getTime()).toBeGreaterThanOrEqual(row.createdAt.getTime());
    expect(await infra.prisma.user.count({ where: { keycloakSub: sub } })).toBe(1);
  });
});
