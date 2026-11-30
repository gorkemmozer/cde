import { Worker } from 'bullmq';
import { QUEUES, redisConnectionFromUrl } from './queues.js';

const connection = redisConnectionFromUrl(process.env.REDIS_URL ?? 'redis://localhost:6379');

// Faz 1'de gerçek dönüştürücülerle doldurulacak; şimdilik iskelet.
const worker = new Worker(
  QUEUES.convert,
  async (job) => {
    console.log(`[convert] iş alındı: ${job.id}`);
  },
  { connection },
);

worker.on('failed', (job, err) => console.error(`[convert] iş başarısız: ${job?.id}`, err));

const shutdown = async () => {
  await worker.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

console.log(`[worker] "${QUEUES.convert}" kuyruğu dinleniyor`);
