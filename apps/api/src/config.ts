import { z } from 'zod';

/** Geliştirme varsayılanları docker-compose.yml ile aynıdır; üretimde kullanılmaz. */
const DEV_DEFAULTS = {
  API_HOST: '0.0.0.0',
  API_PORT: '3000',
  DATABASE_URL: 'postgresql://cde:cde@localhost:5432/cde',
  REDIS_URL: 'redis://localhost:6379',
  S3_ENDPOINT: 'http://localhost:8333',
  S3_PUBLIC_ENDPOINT: 'http://localhost:8333',
  S3_REGION: 'us-east-1',
  S3_ACCESS_KEY: 'cde-dev',
  S3_SECRET_KEY: 'cde-dev-secret',
  S3_BUCKET_FILES: 'cde-files',
  S3_BUCKET_DERIVATIVES: 'cde-derivatives',
  OIDC_ISSUER: 'http://localhost:8180/realms/cde',
  OIDC_AUDIENCE: 'cde-api',
} as const;

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_HOST: z.string().min(1),
  API_PORT: z.coerce.number().int().positive(),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  S3_ENDPOINT: z.url(),
  /** Tarayıcının S3'e ulaştığı adres; presigned URL'ler bununla imzalanır */
  S3_PUBLIC_ENDPOINT: z.url(),
  S3_REGION: z.string().min(1),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_BUCKET_FILES: z.string().min(1),
  S3_BUCKET_DERIVATIVES: z.string().min(1),
  OIDC_ISSUER: z.url(),
  OIDC_AUDIENCE: z.string().min(1),
});

export type Config = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const isProd = env.NODE_ENV === 'production';
  const merged = isProd ? env : { ...DEV_DEFAULTS, ...env };
  const result = configSchema.safeParse(merged);
  if (!result.success) {
    throw new Error(`Geçersiz yapılandırma:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
