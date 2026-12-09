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
  /**
   * İmza anahtarlarının (JWKS) okunacağı iç adres. Üretimde issuer genel adrestir
   * (https://auth.<alan>); konteyner içinden ona gitmek NAT arkasında başarısız olabileceği için
   * anahtarlar Keycloak'un iç adresinden okunur. Yoksa `<issuer>/protocol/openid-connect/certs`.
   */
  OIDC_JWKS_URL: z.url().optional(),
  /**
   * API bir ters vekilin (Caddy) arkasında: istemci IP'si X-Forwarded-For'dan alınır. Sayı = güvenilen
   * vekil (atlama) sayısı; üretimde `1` (yalnız Caddy). `true` zincirin tamamına güvenir: istemci
   * kendi IP'sini seçebilir (2.12 bulgu 10)
   */
  TRUST_PROXY: z
    .string()
    .regex(/^(true|false|[0-9])$/, 'TRUST_PROXY: true, false or the number of proxies (0–9)')
    .default('false')
    .transform((v) => (v === 'true' ? true : v === 'false' ? false : Number(v))),
  /** Kişi (token'daki sub) veya IP başına dakikada en fazla istek */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(1200),
});

/** Geliştirme varsayılanlarındaki sırlar üretimde kabul edilmez */
const DEV_SECRETS = [DEV_DEFAULTS.S3_ACCESS_KEY, DEV_DEFAULTS.S3_SECRET_KEY];

/** Üretim yapılandırmasının güvenlik denetimleri (dilim 1.8b); sorun listesi döner */
function productionProblems(c: z.infer<typeof configSchema>): string[] {
  const problems: string[] = [];
  if (c.TRUST_PROXY === true)
    problems.push(
      'TRUST_PROXY=true trusts the whole proxy chain; in production give the number of proxies (e.g. 1)',
    );
  if (
    DEV_SECRETS.includes(c.S3_ACCESS_KEY as never) ||
    DEV_SECRETS.includes(c.S3_SECRET_KEY as never)
  )
    problems.push('S3 keys are the development defaults');
  const db = new URL(c.DATABASE_URL);
  if (!db.password || db.password === 'cde')
    problems.push('DATABASE_URL password is empty or the default');
  if (!new URL(c.REDIS_URL).password) problems.push('REDIS_URL has no password');
  for (const key of ['OIDC_ISSUER', 'S3_PUBLIC_ENDPOINT'] as const)
    if (new URL(c[key]).protocol !== 'https:') problems.push(`${key} is not https`);
  return problems;
}

export type Config = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const isProd = env.NODE_ENV === 'production';
  const merged = isProd ? env : { ...DEV_DEFAULTS, ...env };
  const result = configSchema.safeParse(merged);
  if (!result.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`);
  }
  if (isProd) {
    const problems = productionProblems(result.data);
    if (problems.length)
      throw new Error(`Unsafe production configuration:\n- ${problems.join('\n- ')}`);
  }
  return result.data;
}
