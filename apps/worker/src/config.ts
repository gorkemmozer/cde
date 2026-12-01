import { z } from 'zod';

const DEV_DEFAULTS = {
  DATABASE_URL: 'postgresql://cde:cde@localhost:5432/cde',
  REDIS_URL: 'redis://localhost:6379',
  S3_ENDPOINT: 'http://localhost:8333',
  S3_REGION: 'us-east-1',
  S3_ACCESS_KEY: 'cde-dev',
  S3_SECRET_KEY: 'cde-dev-secret',
  S3_BUCKET_FILES: 'cde-files',
  S3_BUCKET_DERIVATIVES: 'cde-derivatives',
  WORKER_CONCURRENCY: '1',
  // Geliştirmede docker-compose'daki Mailpit (http://localhost:8025)
  SMTP_HOST: 'localhost',
  SMTP_PORT: '1025',
  SMTP_FROM: 'cde@localhost',
  SMTP_STARTTLS: 'false',
  APP_URL: 'http://localhost:8080',
} as const;

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  S3_ENDPOINT: z.url(),
  S3_REGION: z.string().min(1),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_BUCKET_FILES: z.string().min(1),
  S3_BUCKET_DERIVATIVES: z.string().min(1),
  /** IFC dönüştürme bellek yoğun (15 MB IFC ≈ 0,5 GB); varsayılan tek iş. */
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8),
  /** Bildirim e-postası (ADR 0013). SMTP_HOST boşsa e-posta kapalı, yalnızca uygulama içi bildirim */
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_FROM: z.string().default(''),
  SMTP_USER: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),
  SMTP_STARTTLS: bool.default(true),
  SMTP_SSL: bool.default(false),
  /** E-postadaki bağlantıların kökü (ör. https://cde.ornek.com) */
  APP_URL: z.url().default('http://localhost:8080'),
});

export type WorkerConfig = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const merged = env.NODE_ENV === 'production' ? env : { ...DEV_DEFAULTS, ...env };
  const r = schema.safeParse(merged);
  if (!r.success) throw new Error(`Geçersiz worker yapılandırması:\n${z.prettifyError(r.error)}`);
  return r.data;
}
