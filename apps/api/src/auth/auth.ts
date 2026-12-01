import type { FastifyInstance, FastifyReply } from 'fastify';
import { errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { z } from 'zod';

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

function unauthorized(reply: FastifyReply, description: string) {
  return reply
    .code(401)
    .header('www-authenticate', `Bearer error="invalid_token", error_description="${description}"`)
    .send({ error: 'unauthorized', message: description });
}

/**
 * Tüm rotalara Bearer JWT doğrulaması ekler. Yalnızca `config: { public: true }` olan rotalar
 * muaftır; bilinmeyen rotalar da korumalıdır (404 yerine 401, uç nokta sızdırmaz).
 */
export function registerAuth(app: FastifyInstance, opts: AuthOptions) {
  app.decorateRequest('user', null);

  app.addHook('onRequest', async (request, reply) => {
    if (request.routeOptions.config.public === true) return;

    const header = request.headers.authorization;
    const match = header?.match(/^Bearer ([A-Za-z0-9._~+/=-]+)$/);
    if (!match?.[1]) return unauthorized(reply, 'missing bearer token');

    try {
      const { payload } = await jwtVerify(match[1], opts.getKey, {
        issuer: opts.issuer,
        audience: opts.audience,
        algorithms: ['RS256'],
        clockTolerance: 5,
      });
      const claims = claimsSchema.parse(payload);
      request.user = {
        sub: claims.sub,
        username: claims.preferred_username,
        email: claims.email ?? null,
        emailVerified: claims.email_verified === true,
        name: claims.name ?? null,
        roles: claims.realm_access?.roles ?? [],
      };
    } catch (err) {
      if (err instanceof errors.JOSEError || err instanceof z.ZodError) {
        request.log.info({ code: (err as errors.JOSEError).code }, 'token rejected');
        return unauthorized(reply, 'invalid token');
      }
      throw err;
    }
  });
}

/** Korumalı rotada kullanıcıyı döndürür; auth hook'u çalışmadıysa programlama hatasıdır. */
export function requireUser(user: AuthUser | null): AuthUser {
  if (!user) throw new Error('requireUser: korumalı rotada kullanıcı yok');
  return user;
}
