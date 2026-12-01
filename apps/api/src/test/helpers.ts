import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import type { MeResponse } from '@cde/shared';
import { buildApp, type AppDeps } from '../app.js';
import type { AuthUser } from '../auth/auth.js';
import type { UserStore } from '../routes/me.js';

type SigningKey = Parameters<SignJWT['sign']>[0];

export const ISSUER = 'http://keycloak.test/realms/cde';
export const AUDIENCE = 'cde-api';

/** Test için RSA anahtar çifti, yerel JWKS ve token üretici. */
export async function createTestKeys() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const getKey = createLocalJWKSet({ keys: [jwk] });

  async function sign(
    claims: JWTPayload = {},
    opts: { expiresIn?: string | number; key?: SigningKey; alg?: string } = {},
  ) {
    return new SignJWT({
      preferred_username: 'editor',
      email: 'editor@cde.local',
      email_verified: true,
      name: 'Mehmet Düzenleyici',
      ...claims,
    })
      .setProtectedHeader({ alg: opts.alg ?? 'RS256', kid: 'test-key' })
      .setSubject((claims.sub as string | undefined) ?? 'user-sub-1')
      .setIssuer((claims.iss as string | undefined) ?? ISSUER)
      .setAudience((claims.aud as string | string[] | undefined) ?? AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(opts.expiresIn ?? '5m')
      .sign(opts.key ?? privateKey);
  }

  return { getKey, sign };
}

export class FakeUserStore implements UserStore {
  calls: AuthUser[] = [];
  async upsertFromAuth(user: AuthUser): Promise<Omit<MeResponse, 'canCreateProjects'>> {
    this.calls.push(user);
    return {
      id: '0193a5b0-0000-7000-8000-000000000001',
      username: user.username,
      email: user.email,
      name: user.name,
    };
  }
}

/** Birim testinde kullanılmaması gereken bağımlılık: erişilirse açık hata verir. */
function unavailable<T>(what: string): T {
  return new Proxy(
    {},
    {
      get: () => {
        throw new Error(
          `Birim testinde ${what} kullanılamaz; davranış *.int.test.ts ile test edilir`,
        );
      },
    },
  ) as T;
}

export async function buildTestApp(overrides: Partial<AppDeps> = {}) {
  const keys = await createTestKeys();
  const users = new FakeUserStore();
  const app = buildApp({
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
    healthChecks: { database: async () => {} },
    users,
    // Birim testlerinde DB'ye dokunan rotalar çağrılmaz; DB davranışı *.int.test.ts'te
    db: unavailable<AppDeps['db']>('DB'),
    storage: unavailable<AppDeps['storage']>('S3'),
    derivatives: unavailable<AppDeps['derivatives']>('S3'),
    jobs: unavailable<AppDeps['jobs']>('kuyruk'),
    ...overrides,
  });
  return { app, users, ...keys };
}
