import Fastify, { type FastifyServerOptions } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { registerAuth, type AuthOptions } from './auth/auth.js';
import { healthRoutes, type HealthCheck } from './routes/health.js';
import { meRoutes, type UserStore } from './routes/me.js';

export const API_VERSION = '0.0.0';

export interface AppDeps {
  auth: AuthOptions;
  healthChecks: Record<string, HealthCheck>;
  users: UserStore;
}

export function buildApp(deps: AppDeps, opts: FastifyServerOptions = {}) {
  const app = Fastify(opts);
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  registerAuth(app, deps.auth);
  app.register(healthRoutes(deps.healthChecks, API_VERSION));
  app.register(meRoutes(deps.users));

  return app;
}
