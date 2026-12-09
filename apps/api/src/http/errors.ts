import type { FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { Prisma } from '@cde/db';

/** Beklenen, kullanıcıya gösterilebilir hata. */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Record') => new HttpError(404, 'not_found', `${what} not found`);
export const forbidden = () =>
  new HttpError(403, 'forbidden', 'You do not have permission to do this');
export const conflict = (message: string) => new HttpError(409, 'conflict', message);

export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err, request, reply) => {
    if (err instanceof HttpError) {
      // Reddedilen erişim denemesi günlüğe yazılır (audit tablosu yalnızca değişiklikleri tutar)
      if (err.statusCode === 403) {
        request.log.warn(
          { sub: request.user?.sub, method: request.method, url: request.url, code: err.code },
          'access denied',
        );
      }
      return reply.code(err.statusCode).send({ error: err.code, message: err.message });
    }
    if (hasZodFastifySchemaValidationErrors(err)) {
      const message = err.validation.map((v) => v.message).join('; ');
      return reply.code(400).send({ error: 'validation', message });
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return reply
        .code(409)
        .send({ error: 'conflict', message: 'An item with the same name already exists' });
    }
    const e = err as { statusCode?: number; message?: string };
    const status = e.statusCode ?? 500;
    if (status >= 500) request.log.error(err);
    return reply.code(status).send({
      error: status >= 500 ? 'internal' : 'bad_request',
      message: status >= 500 ? 'Unexpected error' : (e.message ?? 'Invalid request'),
    });
  });
}
