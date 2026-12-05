import { createPrisma } from '@cde/db';
import {
  CONVERT_JOB_OPTIONS,
  convertJobId,
  convertJobSchema,
  EMAIL_JOB_OPTIONS,
  emailJobId,
  emailJobSchema,
  QUEUES,
  type ConvertJob,
  type EmailJob,
} from '@cde/shared';
import { Queue, Worker } from 'bullmq';
import { loadConfig } from './config.js';
import { fragmentsMeta, ifcToFragments } from './convert/ifc.js';
import { backfillDerivativeMeta, processConvert, type ProcessDeps } from './convert/process.js';
import { sweepPending } from './convert/sweep.js';
import { processEmail, sendDigests, sweepPendingEmails } from './email/process.js';
import { createSmtpSender } from './email/smtp.js';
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
      meta: fragmentsMeta,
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
const backfill = () =>
  backfillDerivativeMeta(deps)
    .then((n) => n && log(`yan bilgi tamamlandı: ${n} türev`))
    .catch((err: unknown) => console.error('[backfill]', err));
const sweepAll = () => Promise.all([sweep(), sweepUploads(), backfill()]);
void sweepAll();
const sweepTimer = setInterval(sweepAll, 5 * 60_000);

// Bildirim e-postaları (ADR 0013); SMTP yapılandırılmamışsa yalnızca uygulama içi bildirim
const email = config.SMTP_HOST ? startEmail() : undefined;
function startEmail() {
  const sender = createSmtpSender(config);
  const w = new Worker(
    QUEUES.email,
    async (job) => {
      const { notificationId } = emailJobSchema.parse(job.data);
      return processEmail(db, sender, config.APP_URL, notificationId);
    },
    { connection, concurrency: 2 },
  );
  w.on('failed', (job, err) => console.error(`[email] başarısız: ${job?.id}: ${err.message}`));
  const q = new Queue<EmailJob>(QUEUES.email, { connection });
  const sweepEmails = () =>
    sweepPendingEmails(db, async (notificationId) => {
      await q.add(
        'email',
        { notificationId },
        { ...EMAIL_JOB_OPTIONS, jobId: emailJobId({ notificationId }) },
      );
    })
      .then((n) => n > 0 && console.log(`[email] ${n} bekleyen e-posta yeniden kuyruklandı`))
      .catch((err: unknown) => console.error('[email]', err));
  // Günlük özet (2.11b): 10 dakikada bir bakılır; kişinin özet saatinde bir kez gönderilir
  const digests = () =>
    sendDigests(db, sender, config.APP_URL)
      .then((n) => n > 0 && console.log(`[email] ${n} günlük özet gönderildi`))
      .catch((err: unknown) => console.error('[email] özet', err));
  void sweepEmails();
  void digests();
  const timer = setInterval(() => {
    void sweepEmails();
  }, 60_000);
  const digestTimer = setInterval(() => {
    void digests();
  }, 10 * 60_000);
  console.log(
    `[email] "${QUEUES.email}" kuyruğu dinleniyor (${config.SMTP_HOST}:${config.SMTP_PORT})`,
  );
  return { worker: w, queue: q, timer, digestTimer };
}
if (!email) console.log('[email] SMTP_HOST yok: e-posta bildirimi kapalı');

const shutdown = async () => {
  clearInterval(sweepTimer);
  if (email) {
    clearInterval(email.timer);
    clearInterval(email.digestTimer);
    await email.worker.close();
    await email.queue.close();
  }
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
