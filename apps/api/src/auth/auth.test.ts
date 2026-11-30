import { generateKeyPair } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../test/helpers.js';

describe('kimlik doğrulama', () => {
  let t: Awaited<ReturnType<typeof buildTestApp>>;
  beforeAll(async () => {
    t = await buildTestApp();
  });
  afterAll(() => t.app.close());

  const me = (token?: string) =>
    t.app.inject({
      method: 'GET',
      url: '/me',
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });

  it('geçerli token kabul edilir', async () => {
    const res = await me(await t.sign());
    expect(res.statusCode).toBe(200);
  });

  it('token yoksa 401 ve WWW-Authenticate döner', async () => {
    const res = await me();
    expect(res.statusCode).toBe(401);
    expect(res.headers['www-authenticate']).toMatch(/^Bearer /);
  });

  it('Bearer olmayan şema reddedilir', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/me',
      headers: { authorization: `Basic ${Buffer.from('a:b').toString('base64')}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it.each([
    ['yanlış audience (ör. ID token)', { aud: 'cde-web' }],
    ['yanlış issuer', { iss: 'http://evil.test/realms/cde' }],
    ['preferred_username eksik', { preferred_username: undefined }],
  ])('%s reddedilir', async (_, claims) => {
    const res = await me(await t.sign(claims));
    expect(res.statusCode).toBe(401);
  });

  it('süresi dolmuş token reddedilir', async () => {
    const res = await me(await t.sign({}, { expiresIn: Math.floor(Date.now() / 1000) - 60 }));
    expect(res.statusCode).toBe(401);
  });

  it('başka anahtarla imzalanmış token reddedilir', async () => {
    const other = await generateKeyPair('RS256');
    const res = await me(await t.sign({}, { key: other.privateKey }));
    expect(res.statusCode).toBe(401);
  });

  it('imzası bozulmuş token reddedilir', async () => {
    const token = await t.sign();
    const tampered = token.slice(0, -4) + (token.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    expect((await me(tampered)).statusCode).toBe(401);
  });

  it('alg=none token reddedilir', async () => {
    const [, payload] = (await t.sign()).split('.');
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    expect((await me(`${header}.${payload}.`)).statusCode).toBe(401);
  });

  it('bilinmeyen rotalar da korumalıdır (404 yerine 401)', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/admin/secret' });
    expect(res.statusCode).toBe(401);
  });

  it('public rota token istemez', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
  });
});
