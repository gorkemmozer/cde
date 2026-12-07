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

  it('imzasız sahte sub ile yeni kova alınamaz, başkasının kovası doldurulamaz (2.12 bulgu 9)', async () => {
    const t = await buildTestApp({ rateLimitPerMinute: 5 });
    const forged = (sub: string) =>
      `${Buffer.from('{"alg":"RS256"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.x`;
    const codes: number[] = [];
    for (let i = 0; i < 8; i++)
      codes.push(
        (
          await t.app.inject({
            method: 'GET',
            url: '/me',
            headers: { authorization: `Bearer ${forged(`x-${i}`)}` },
          })
        ).statusCode,
      );
    // Hepsi aynı IP kovasında: 5 istekten sonra 429
    expect(codes.slice(0, 5).every((c) => c === 401)).toBe(true);
    expect(codes.slice(5).every((c) => c === 429)).toBe(true);
    // Sahte "kurban" token'larıyla dolan kova IP'nindir; gerçek kurbanın kovası boş kalır
    const token = await t.sign({ sub: 'kurban' });
    const real = await t.app.inject({
      method: 'GET',
      url: '/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(real.statusCode).toBe(200);
    await t.app.close();
  });
});
