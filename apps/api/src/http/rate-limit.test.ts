import { describe, expect, it } from 'vitest';
import { buildTestApp } from '../test/helpers.js';

describe('hız sınırı (1.8b)', () => {
  it('kişi başına sınır aşılınca 429 ve Türkçe mesaj; başka kişi etkilenmez', async () => {
    const t = await buildTestApp({ rateLimitPerMinute: 3 });
    const as = async (sub: string) => {
      const token = await t.sign({ sub });
      return t.app.inject({
        method: 'GET',
        url: '/me',
        headers: { authorization: `Bearer ${token}` },
      });
    };
    for (let i = 0; i < 3; i++) expect((await as('ali')).statusCode).toBe(200);
    const limited = await as('ali');
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ error: 'rate_limited', message: /Çok fazla istek/ });
    expect((await as('veli')).statusCode).toBe(200);
    await t.app.close();
  });

  it('token olmayan veya geçersiz token’lı istekler de (IP başına) sayılır', async () => {
    const t = await buildTestApp({ rateLimitPerMinute: 2 });
    const bad = () =>
      t.app.inject({ method: 'GET', url: '/me', headers: { authorization: 'Bearer bozuk' } });
    expect((await bad()).statusCode).toBe(401);
    expect((await bad()).statusCode).toBe(401);
    expect((await bad()).statusCode).toBe(429);
    expect((await t.app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(429);
    await t.app.close();
  });
});
