import { Redis } from 'ioredis';
import { HeadBucketCommand } from '@aws-sdk/client-s3';
import type { AppDeps } from '../app.js';
import type { Config } from '../config.js';
import { createPrisma } from './db.js';
import { createRedis } from './redis.js';
import { createJobQueue } from './jobs.js';
import { createS3 } from './s3.js';
import { createS3Storage } from './storage.js';
import { PrismaUserStore } from './users.js';

/** Gerçek altyapı bağlantıları (auth hariç). server.ts ve entegrasyon testleri kullanır. */
export function createInfraDeps(config: Config) {
  const prisma = createPrisma(config.DATABASE_URL);
  const redis = createRedis(config.REDIS_URL);
  const s3 = createS3(config);
  const publicS3 = createS3({ ...config, S3_ENDPOINT: config.S3_PUBLIC_ENDPOINT });
  // BullMQ ayrı ve kalıcı bir bağlantı ister (sağlık kontrolünün hızlı-hata bağlantısı değil)
  const queueRedis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
  const jobs = createJobQueue(queueRedis);

  const bucketChecks = Object.fromEntries(
    [config.S3_BUCKET_FILES, config.S3_BUCKET_DERIVATIVES].map((bucket) => [
      `s3:${bucket}`,
      async () => {
        await s3.send(new HeadBucketCommand({ Bucket: bucket }));
      },
    ]),
  );

  const deps: Omit<AppDeps, 'auth'> = {
    healthChecks: {
      database: async () => {
        await prisma.$queryRaw`SELECT 1`;
      },
      redis: async () => {
        if (redis.status === 'wait') await redis.connect();
        await redis.ping();
      },
      ...bucketChecks,
    },
    users: new PrismaUserStore(prisma),
    db: prisma,
    storage: createS3Storage(s3, publicS3, config.S3_BUCKET_FILES),
    derivatives: createS3Storage(s3, publicS3, config.S3_BUCKET_DERIVATIVES),
    jobs,
  };

  async function close() {
    await jobs.close();
    await Promise.allSettled([prisma.$disconnect(), redis.quit(), queueRedis.quit()]);
    s3.destroy();
    publicS3.destroy();
  }

  return { deps, prisma, s3, close };
}
