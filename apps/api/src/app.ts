import Fastify, { type FastifyServerOptions } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { registerAuth, type AuthOptions } from './auth/auth.js';
import type { PrismaClient } from '@cde/db';
import { registerErrorHandler } from './http/errors.js';
import type { JobQueue } from './infra/jobs.js';
import type { FileStorage } from './infra/storage.js';
import { documentRoutes } from './routes/documents.js';
import { folderRoutes } from './routes/folders.js';
import { uploadRoutes } from './routes/uploads.js';
import { memberRoutes } from './routes/members.js';
import { projectRoutes } from './routes/projects.js';
import { searchRoutes } from './routes/search.js';
import { directoryRoutes } from './routes/directory.js';
import { folderPermissionRoutes } from './routes/folder-permissions.js';
import { fileOperationRoutes } from './routes/file-operations.js';
import { healthRoutes, type HealthCheck } from './routes/health.js';
import { meRoutes, type UserStore } from './routes/me.js';

export const API_VERSION = '0.0.0';

export interface AppDeps {
  auth: AuthOptions;
  healthChecks: Record<string, HealthCheck>;
  users: UserStore;
  db: PrismaClient;
  storage: FileStorage;
  /** Dönüştürülmüş çıktılar (cde-derivatives) */
  derivatives: FileStorage;
  jobs: JobQueue;
}

export function buildApp(deps: AppDeps, opts: FastifyServerOptions = {}) {
  const app = Fastify(opts);
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  registerErrorHandler(app);
  registerAuth(app, deps.auth);
  app.register(healthRoutes(deps.healthChecks, API_VERSION));
  app.register(meRoutes(deps.users));
  app.register(projectRoutes(deps.db, deps.users));
  app.register(memberRoutes(deps.db, deps.users));
  app.register(directoryRoutes(deps.db, deps.users));
  app.register(folderRoutes(deps.db, deps.users));
  app.register(folderPermissionRoutes(deps.db, deps.users));
  app.register(fileOperationRoutes(deps));
  app.register(uploadRoutes(deps));
  app.register(searchRoutes(deps.db, deps.users));
  app.register(documentRoutes(deps.db, deps.users, deps.storage, deps.derivatives));

  return app;
}
