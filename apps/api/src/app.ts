import rateLimit from '@fastify/rate-limit';
import { createHeavyGate, type HeavyGate } from './http/heavy.js';
import Fastify, { type FastifyRequest, type FastifyServerOptions } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { registerAuth, verifyRequest, type AuthOptions } from './auth/auth.js';
import type { PrismaClient } from '@cde/db';
import { HttpError, registerErrorHandler } from './http/errors.js';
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
import { toolRoutes } from './routes/tools.js';
import { notificationRoutes } from './routes/notifications.js';
import { issueRoutes } from './routes/issues.js';
import { issueSettingsRoutes } from './routes/issue-settings.js';
import { fileAttributeRoutes } from './routes/file-attributes.js';
import { fileActivityRoutes } from './routes/file-activity.js';
import { zipDownloadRoutes } from './routes/zip-download.js';
import { stampRoutes } from './routes/stamps.js';
import { activityLogRoutes } from './routes/activity-log.js';
import { locationRoutes } from './routes/locations.js';
import { rfiRoutes } from './routes/rfis.js';
import { rfiExportRoutes } from './routes/rfi-export.js';
import { issueFilterRoutes } from './routes/issue-filters.js';
import { issueExportRoutes } from './routes/issue-export.js';
import { issueBcfRoutes } from './routes/issue-bcf.js';
import { markupRoutes } from './routes/markups.js';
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
  /** Dakikada kişi/IP başına en fazla istek (varsayılan 1200) */
  rateLimitPerMinute?: number;
  /** Ağır işlem kapısı (2.12 bulgu 4); verilmezse kişi başına 1, toplam 3 */
  heavy?: HeavyGate;
}

/**
 * Hız sınırı anahtarı: **imzası doğrulanmış** token'daki kişi, değilse (yok, bozuk, sahte, süresi
 * geçmiş) istemci IP'si. Aynı NAT arkasındaki dış firma kullanıcıları birbirinin sınırını tüketmez;
 * sahte `sub`'larla her istekte yeni kova alınamaz, başkasının kovası da doldurulamaz (2.12 bulgu 9).
 * Doğrulama sonucu kimlik doğrulamayla paylaşılır (istek başına bir kez).
 */
export async function rateLimitKey(request: FastifyRequest, auth: AuthOptions): Promise<string> {
  const user = await verifyRequest(request, auth);
  return user instanceof Error ? `ip:${request.ip}` : `sub:${user.sub}`;
}

export function buildApp(deps: AppDeps, opts: FastifyServerOptions = {}) {
  const app = Fastify(opts);
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  registerErrorHandler(app);
  // Hız sınırı (rota düzeyi onRequest) kimlik doğrulamadan (preParsing) önce çalışır: geçersiz
  // token'larla yapılan istekler de sayılır
  app.register(rateLimit, {
    max: deps.rateLimitPerMinute ?? 1200,
    timeWindow: 60_000,
    keyGenerator: (request) => rateLimitKey(request, deps.auth),
    errorResponseBuilder: () =>
      new HttpError(429, 'rate_limited', 'Çok fazla istek; biraz sonra tekrar deneyin'),
  });
  registerAuth(app, deps.auth);
  const heavyDeps = { ...deps, heavy: deps.heavy ?? createHeavyGate() };
  app.register(healthRoutes(deps.healthChecks, API_VERSION));
  app.register(meRoutes(deps.users));
  app.register(projectRoutes(deps.db, deps.users, deps.storage));
  app.register(memberRoutes(deps.db, deps.users));
  app.register(directoryRoutes(deps.db, deps.users));
  app.register(folderRoutes(deps.db, deps.users));
  app.register(folderPermissionRoutes(deps.db, deps.users));
  app.register(toolRoutes(deps.db, deps.users));
  app.register(notificationRoutes(deps.db, deps.users));
  app.register(issueRoutes(deps));
  app.register(issueSettingsRoutes(deps));
  app.register(fileAttributeRoutes(deps));
  app.register(fileActivityRoutes(deps));
  app.register(zipDownloadRoutes(heavyDeps));
  app.register(stampRoutes(deps));
  app.register(activityLogRoutes(deps));
  app.register(locationRoutes(deps));
  app.register(rfiRoutes(deps));
  app.register(issueFilterRoutes(deps));
  app.register(issueExportRoutes(heavyDeps));
  app.register(rfiExportRoutes(heavyDeps));
  app.register(issueBcfRoutes(heavyDeps));
  app.register(markupRoutes(deps.db, deps.users));
  app.register(fileOperationRoutes(deps));
  app.register(uploadRoutes(deps));
  app.register(searchRoutes(deps.db, deps.users));
  app.register(documentRoutes(deps.db, deps.users, deps.storage, deps.derivatives));

  return app;
}
