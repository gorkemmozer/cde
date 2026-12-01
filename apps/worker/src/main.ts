import { createPrisma } from '@cde/db';
import {
  CONVERT_JOB_OPTIONS,
  convertJobId,
  convertJobSchema,
  QUEUES,
  type ConvertJob,
} from '@cde/shared';
import { Queue, Worker } from 'bullmq';
import { loadConfig } from './config.js';
import { ifcToFragments } from './convert/ifc.js';
import { processConvert, type ProcessDeps } from './convert/process.js';
import { sweepPending } from './convert/sweep.js';
import { createRedis } from './queues.js';
import { createObjectStore, createS3 } from './storage.js';
import { sweepStaleUploads } from './uploads/sweep.js';

const config = loadConfig();
const connection = createRedis(config.REDIS_URL);
const db = createPrisma(config.DATABASE_URL);
const s3 = createS3(config);
const log = (msg: string) => console.log(`[convert] ${msg}`);

const store = createObjectStore(s3);
const deps: ProcessDeps = {
  db,
  store,
  buckets: { files: config.S3_BUCKET_FILES, derivatives: config.S3_BUCKET_DERIVATIVES },
  converters: {
    fragments: {
      convert: (b) => ifcToFragments(b),
      fileName: 'model.frag',
      contentType: 'application/octet-stream',
    },
  },
  log,
};

const worker = new Worker(
  QUEUES.convert,
  async (job) => {
    const data = convertJobSchema.parse(job.data);
    const finalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    log(`başladı: ${data.kind} ${data.versionId} (deneme ${job.attemptsMade + 1})`);
    return processConvert(deps, data, { finalAttempt });
  },
  { connection, concurrency: config.WORKER_CONCURRENCY },
);
worker.on('failed', (job, err) => console.error(`[convert] başarısız: ${job?.id}: ${err.message}`));

// Kaybolan işler için periyodik tarama
const queue = new Queue<ConvertJob>(QUEUES.convert, { connection });
const enqueue = async (job: ConvertJob) => {
  await queue.add('convert', job, { ...CONVERT_JOB_OPTIONS, jobId: convertJobId(job) });
};
const sweep = () =>
  sweepPending(db, enqueue)
    .then((n) => n > 0 && log(`${n} bekleyen türev yeniden kuyruklandı`))
    .catch((err: unknown) => console.error('[sweep]', err));
const sweepUploads = () =>
  sweepStaleUploads(db, (key, id) => store.abortMultipart(config.S3_BUCKET_FILES, key, id))
    .then((n) => n > 0 && console.log(`[uploads] ${n} yarım yükleme temizlendi`))
    .catch((err: unknown) => console.error('[uploads]', err));
const sweepAll = () => Promise.all([sweep(), sweepUploads()]);
void sweepAll();
const sweepTimer = setInterval(sweepAll, 5 * 60_000);

const shutdown = async () => {
  clearInterval(sweepTimer);
  await worker.close();
  await queue.close();
  await db.$disconnect();
  await connection.quit();
  s3.destroy();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

log(`"${QUEUES.convert}" kuyruğu dinleniyor (eşzamanlılık ${config.WORKER_CONCURRENCY})`);
