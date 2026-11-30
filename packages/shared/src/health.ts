import { z } from 'zod';

export const healthCheckStatusSchema = z.enum(['ok', 'error']);

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.string(),
  version: z.string(),
  /** Bağımlılık adı → durum (ör. database, redis, s3:cde-files) */
  checks: z.record(z.string(), healthCheckStatusSchema),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
