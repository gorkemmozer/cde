import { convertJobSchema, QUEUES } from '@cde/shared';
import { Worker } from 'bullmq';
import { createRedis } from './queues.js';

const connection = createRedis(process.env.REDIS_URL ?? 'redis://localhost:6379');

// Dönüştürücüler 1.3'te (IFC → Fragments) eklenecek; şimdilik iş doğrulanıp kaydedilir.
const worker = new Worker(
  QUEUES.convert,
  async (job) => {
    const data = convertJobSchema.parse(job.data);
    console.log(`[convert] iş alındı: ${data.kind} ${data.versionId} (henüz işleyici yok)`);
  },
  { connection, concurrency: 1 },
);

worker.on('failed', (job, err) => console.error(`[convert] iş başarısız: ${job?.id}`, err));

const shutdown = async () => {
  await worker.close();
  await connection.quit();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

console.log(`[worker] "${QUEUES.convert}" kuyruğu dinleniyor`);
