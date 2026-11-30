import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Prisma CLI .env'i kendisi yüklemez; kökteki .env varsa onu kullan.
const rootEnv = new URL('../../.env', import.meta.url);
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    // Geliştirme varsayılanı docker-compose.yml ile aynıdır.
    url: process.env.DATABASE_URL ?? 'postgresql://cde:cde@localhost:5432/cde',
  },
});
