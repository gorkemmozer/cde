import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { z } from 'zod';
import { HttpError } from '../http/errors.js';

/** Doğrulanmış access token'dan çıkarılan kullanıcı kimliği. */
export interface AuthUser {
  sub: string;
  username: string;
  email: string | null;
  /** E-posta Keycloak'ta doğrulanmış mı; doğrulanmamış e-postayla üye eklenmez */
  emailVerified: boolean;
  name: string | null;
  /** Keycloak realm rolleri (ör. project-creator) */
  roles: string[];
}

declare module 'fastify' {
  interface FastifyContextConfig {
    /** true ise rota kimlik doğrulaması istemez. Varsayılan: korumalı. */
    public?: boolean;
  }
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

export interface AuthOptions {
  issuer: string;
  audience: string;
  getKey: JWTVerifyGetKey;
}

const claimsSchema = z.object({
  sub: z.string().min(1),
  preferred_username: z.string().min(1),
  email: z.string().optional(),
  email_verified: z.boolean().optional(),
  name: z.string().optional(),
  realm_access: z.object({ roles: z.array(z.string()) }).optional(),
});

/** Doğrulama sonucu istek başına bir kez: hız sınırı anahtarı ve kimlik doğrulama paylaşır */
const verified = new WeakMap<FastifyRequest, Promise<AuthUser | Error>>();

/**
 * İsteğin Bearer token'ını doğrular (imza, yayıncı, hedef kitle, süre). Token yoksa `missing`,
 * geçersizse `invalid` hatası döner; sonuç istek başına önbelleğe alınır.
 */
export function verifyRequest(
  request: FastifyRequest,
  opts: AuthOptions,
): Promise<AuthUser | Error> {
  let result = verified.get(request);
  if (!result) {
    result = verifyBearer(request.headers.authorization, opts);
    verified.set(request, result);
  }
  return result;
}

async function verifyBearer(
  header: string | undefined,
  opts: AuthOptions,
): Promise<AuthUser | Error> {
  const match = header?.match(/^Bearer ([A-Za-z0-9._~+/=-]+)$/);
  if (!match?.[1]) return new Error('missing');
  try {
    const { payload } = await jwtVerify(match[1], opts.getKey, {
      issuer: opts.issuer,
      audience: opts.audience,
      algorithms: ['RS256'],
      clockTolerance: 5,
    });
    const claims = claimsSchema.parse(payload);
    return {
      sub: claims.sub,
      username: claims.preferred_username,
      email: claims.email ?? null,
      emailVerified: claims.email_verified === true,
      name: claims.name ?? null,
      roles: claims.realm_access?.roles ?? [],
    };
  } catch (err) {
    if (err instanceof errors.JOSEError || err instanceof z.ZodError)
      return Object.assign(new Error('invalid'), { code: (err as errors.JOSEError).code });
    throw err;
  }
}

function unauthorized(reply: FastifyReply, description: string): HttpError {
  reply.header(
    'www-authenticate',
    `Bearer error="invalid_token", error_description="${description}"`,
  );
  return new HttpError(401, 'unauthorized', description);
}

/**
 * Tüm rotalara Bearer JWT doğrulaması ekler. Yalnızca `config: { public: true }` olan rotalar
 * muaftır; bilinmeyen rotalar da korumalıdır (404 yerine 401, uç nokta sızdırmaz).
 */
export function registerAuth(app: FastifyInstance, opts: AuthOptions) {
  app.decorateRequest('user', null);

  // `preParsing`: gövde okunmadan önce, ama rota düzeyindeki hız sınırından (onRequest) sonra
  // çalışır; böylece geçersiz token'lı istekler de sınıra sayılır (dilim 1.8b)
  app.addHook('preParsing', async (request, reply, payload) => {
    if (request.routeOptions.config.public === true) return payload;

    const result = await verifyRequest(request, opts);
    if (result instanceof Error) {
      if (result.message === 'missing') throw unauthorized(reply, 'missing bearer token');
      request.log.info({ code: (result as { code?: string }).code }, 'token rejected');
      throw unauthorized(reply, 'invalid token');
    }
    request.user = result;
    return payload;
  });
}

/** Korumalı rotada kullanıcıyı döndürür; auth hook'u çalışmadıysa programlama hatasıdır. */
export function requireUser(user: AuthUser | null): AuthUser {
  if (!user) throw new Error('requireUser: korumalı rotada kullanıcı yok');
  return user;
}
