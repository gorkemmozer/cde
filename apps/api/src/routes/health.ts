import { healthResponseSchema } from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

export type HealthCheck = () => Promise<void>;

const CHECK_TIMEOUT_MS = 2000;

function withTimeout(check: HealthCheck): Promise<void> {
  return Promise.race([
    check(),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('timeout')), CHECK_TIMEOUT_MS).unref(),
    ),
  ]);
}

export function healthRoutes(checks: Record<string, HealthCheck>, version: string) {
  return async (app: FastifyInstance) => {
    app.withTypeProvider<ZodTypeProvider>().get(
      '/health',
      {
        config: { public: true },
        schema: { response: { 200: healthResponseSchema, 503: healthResponseSchema } },
      },
      async (request, reply) => {
        const entries = Object.entries(checks);
        const results = await Promise.allSettled(entries.map(([, check]) => withTimeout(check)));
        const statuses: Record<string, 'ok' | 'error'> = {};
        results.forEach((r, i) => {
          const [name] = entries[i] as [string, HealthCheck];
          statuses[name] = r.status === 'fulfilled' ? 'ok' : 'error';
          if (r.status === 'rejected') {
            request.log.warn({ check: name, err: r.reason }, 'health check failed');
          }
        });
        const ok = Object.values(statuses).every((s) => s === 'ok');
        return reply.code(ok ? 200 : 503).send({
          status: ok ? 'ok' : 'degraded',
          service: 'api',
          version,
          checks: statuses,
        });
      },
    );
  };
}
