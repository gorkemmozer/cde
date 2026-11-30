import { meResponseSchema, SYSTEM_ROLES, type MeResponse } from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireUser, type AuthUser } from '../auth/auth.js';

export interface UserStore {
  /** Keycloak kimliğine göre kullanıcıyı oluşturur veya bilgilerini günceller. */
  upsertFromAuth(user: AuthUser): Promise<Omit<MeResponse, 'canCreateProjects'>>;
}

export function meRoutes(users: UserStore) {
  return async (app: FastifyInstance) => {
    app
      .withTypeProvider<ZodTypeProvider>()
      .get('/me', { schema: { response: { 200: meResponseSchema } } }, async (request) => {
        const auth = requireUser(request.user);
        const user = await users.upsertFromAuth(auth);
        return { ...user, canCreateProjects: auth.roles.includes(SYSTEM_ROLES.projectCreator) };
      });
  };
}
