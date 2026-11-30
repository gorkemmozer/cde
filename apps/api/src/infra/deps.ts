import { HeadBucketCommand } from '@aws-sdk/client-s3';
import type { AppDeps } from '../app.js';
import type { Config } from '../config.js';
import { createPrisma } from './db.js';
import { createRedis } from './redis.js';
import { createS3 } from './s3.js';
import { PrismaUserStore } from './users.js';

/** Gerçek altyapı bağlantıları (auth hariç). server.ts ve entegrasyon testleri kullanır. */
export function createInfraDeps(config: Config) {
  const prisma = createPrisma(config.DATABASE_URL);
  const redis = createRedis(config.REDIS_URL);
  const s3 = createS3(config);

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
  };

  async function close() {
    await Promise.allSettled([prisma.$disconnect(), redis.quit()]);
    s3.destroy();
  }

  return { deps, prisma, close };
}
