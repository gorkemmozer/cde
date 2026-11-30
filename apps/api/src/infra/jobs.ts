import { CONVERT_JOB_OPTIONS, convertJobId, QUEUES, type ConvertJob } from '@cde/shared';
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
      await convert.add('convert', job, { ...CONVERT_JOB_OPTIONS, jobId: convertJobId(job) });
    },
    close: () => convert.close(),
  };
}
