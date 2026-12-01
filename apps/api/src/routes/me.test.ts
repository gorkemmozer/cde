import { meResponseSchema } from '@cde/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../test/helpers.js';

describe('GET /me', () => {
  let t: Awaited<ReturnType<typeof buildTestApp>>;
  beforeAll(async () => {
    t = await buildTestApp();
  });
  afterAll(() => t.app.close());

  it("token'daki kimlikle kullanıcıyı oluşturur/günceller ve döndürür", async () => {
    const token = await t.sign({
      sub: 'kc-123',
      preferred_username: 'ayse',
      email: 'ayse@cde.local',
      name: 'Ayşe',
    });
    const res = await t.app.inject({
      method: 'GET',
      url: '/me',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(200);
    expect(meResponseSchema.parse(res.json())).toMatchObject({
      username: 'ayse',
      email: 'ayse@cde.local',
    });
    expect(t.users.calls).toEqual([
      {
        sub: 'kc-123',
        username: 'ayse',
        email: 'ayse@cde.local',
        emailVerified: true,
        name: 'Ayşe',
        roles: [],
      },
    ]);
  });

  it('email_verified olmayan veya false olan token doğrulanmamış sayılır', async () => {
    for (const email_verified of [undefined, false]) {
      const token = await t.sign({ sub: 'kc-789', email_verified });
      await t.app.inject({
        method: 'GET',
        url: '/me',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(t.users.calls.at(-1)?.emailVerified).toBe(false);
    }
  });

  it('e-posta ve ad olmayan token için null döner', async () => {
    const token = await t.sign({ sub: 'kc-456', email: undefined, name: undefined });
    const res = await t.app.inject({
      method: 'GET',
      url: '/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.json()).toMatchObject({ email: null, name: null });
  });

  it('project-creator realm rolü olan proje açabilir', async () => {
    const token = await t.sign({
      realm_access: { roles: ['default-roles-cde', 'project-creator'] },
    });
    const res = await t.app.inject({
      method: 'GET',
      url: '/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.json()).toMatchObject({ canCreateProjects: true });
  });
});
