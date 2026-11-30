import { healthResponseSchema } from '@cde/shared';
import { describe, expect, it } from 'vitest';
import { buildTestApp } from '../test/helpers.js';

const ok = async () => {};
const fail = async () => {
  throw new Error('down');
};

describe('GET /health', () => {
  it('tüm kontroller geçerse 200 ok', async () => {
    const { app } = await buildTestApp({ healthChecks: { database: ok, redis: ok } });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(healthResponseSchema.parse(res.json())).toMatchObject({
      status: 'ok',
      checks: { database: 'ok', redis: 'ok' },
    });
    await app.close();
  });

  it('bir kontrol başarısızsa 503 degraded ve hangisi olduğu', async () => {
    const { app } = await buildTestApp({ healthChecks: { database: ok, redis: fail } });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({
      status: 'degraded',
      checks: { database: 'ok', redis: 'error' },
    });
    await app.close();
  });

  it('yanıt vermeyen kontrol zaman aşımıyla error olur', async () => {
    const hang = () => new Promise<void>(() => {});
    const { app } = await buildTestApp({ healthChecks: { s3: hang } });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.json()).toMatchObject({ checks: { s3: 'error' } });
    await app.close();
  });
});
