import { afterAll, describe, expect, it } from 'vitest';
import { healthResponseSchema } from '@cde/shared';
import { buildApp } from './app.js';

describe('GET /health', () => {
  const app = buildApp();
  afterAll(() => app.close());

  it('şemaya uygun "ok" yanıtı döner', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    const body = healthResponseSchema.parse(res.json());
    expect(body).toMatchObject({ status: 'ok', service: 'api' });
  });
});
