import {
  CONVERT_JOB_OPTIONS,
  convertJobId,
  EMAIL_JOB_OPTIONS,
  emailJobId,
  QUEUES,
  type ConvertJob,
  type EmailJob,
} from '@cde/shared';
import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';

export interface JobQueue {
  /** Aynı (sürüm, tür) için tekrar çağrı yeni iş oluşturmaz (jobId). */
  enqueueConvert(job: ConvertJob): Promise<void>;
  /** Bildirim e-postası; aynı bildirim için tek iş (jobId). `delayMs`: birleştirilen bildirimler */
  enqueueEmail(job: EmailJob, opts?: { delayMs?: number }): Promise<void>;
  close(): Promise<void>;
}

export function createJobQueue(connection: Redis): JobQueue {
  const convert = new Queue<ConvertJob>(QUEUES.convert, { connection });
  const email = new Queue<EmailJob>(QUEUES.email, { connection });
  return {
    async enqueueConvert(job) {
      await convert.add('convert', job, { ...CONVERT_JOB_OPTIONS, jobId: convertJobId(job) });
    },
    async enqueueEmail(job, opts) {
      await email.add('email', job, {
        ...EMAIL_JOB_OPTIONS,
        jobId: emailJobId(job),
        ...(opts?.delayMs ? { delay: opts.delayMs } : {}),
      });
    },
    close: async () => {
      await Promise.all([convert.close(), email.close()]);
    },
  };
}
