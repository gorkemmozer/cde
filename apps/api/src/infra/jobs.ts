import { convertJobId, QUEUES, type ConvertJob } from '@cde/shared';
import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';

export interface JobQueue {
  /** Aynı (sürüm, tür) için tekrar çağrı yeni iş oluşturmaz (jobId). */
  enqueueConvert(job: ConvertJob): Promise<void>;
  close(): Promise<void>;
}

export function createJobQueue(connection: Redis): JobQueue {
  const convert = new Queue<ConvertJob>(QUEUES.convert, { connection });
  return {
    async enqueueConvert(job) {
      await convert.add('convert', job, {
        jobId: convertJobId(job),
        attempts: 3,
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: 1000,
        removeOnFail: 5000,
      });
    },
    close: () => convert.close(),
  };
}
