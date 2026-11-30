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
