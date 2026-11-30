import { z } from 'zod';
import { derivativeKindSchema } from './files.js';

/** BullMQ kuyruk adları; API iş ekler, worker işler. */
export const QUEUES = { convert: 'convert' } as const;

export const convertJobSchema = z.object({
  versionId: z.uuid(),
  kind: derivativeKindSchema,
});
export type ConvertJob = z.infer<typeof convertJobSchema>;

/** Aynı sürüm+tür için tek iş (BullMQ jobId; ':' kullanılamaz). Tekrar eklemek idempotent. */
export const convertJobId = (job: ConvertJob) => `${job.kind}-${job.versionId}`;

/** Dönüştürme işleri için ortak BullMQ seçenekleri (API ve worker aynı değerleri kullanır). */
export const CONVERT_JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 30_000 },
  removeOnComplete: 1000,
  removeOnFail: 5000,
};
