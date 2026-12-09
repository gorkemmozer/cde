import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

describe('loadConfig', () => {
  it('geliştirmede docker-compose varsayılanlarını kullanır', () => {
    const c = loadConfig({});
    expect(c.API_PORT).toBe(3000);
    expect(c.OIDC_ISSUER).toBe('http://localhost:8180/realms/cde');
  });

  it('ortam değişkenleri varsayılanları ezer', () => {
    expect(loadConfig({ API_PORT: '4000' }).API_PORT).toBe(4000);
  });

  it('üretimde varsayılan kullanmaz; eksik değerde hata verir', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/DATABASE_URL/);
  });

  it('geçersiz URL reddedilir', () => {
    expect(() => loadConfig({ DATABASE_URL: 'not a url' })).toThrow(/DATABASE_URL/);
  });

  const prod = {
    NODE_ENV: 'production',
    API_HOST: '0.0.0.0',
    API_PORT: '3000',
    DATABASE_URL: 'postgresql://cde:Gizli-1234@postgres:5432/cde',
    REDIS_URL: 'redis://:Gizli-5678@redis:6379',
    S3_ENDPOINT: 'http://seaweedfs:8333',
    S3_PUBLIC_ENDPOINT: 'https://dosya.ornek.com',
    S3_REGION: 'us-east-1',
    S3_ACCESS_KEY: 'cde-prod',
    S3_SECRET_KEY: 'uzun-rastgele-sir',
    S3_BUCKET_FILES: 'cde-files',
    S3_BUCKET_DERIVATIVES: 'cde-derivatives',
    OIDC_ISSUER: 'https://auth.ornek.com/realms/cde',
    OIDC_AUDIENCE: 'cde-api',
  };

  it('güvenli üretim yapılandırması kabul edilir; vekil ve hız sınırı varsayılanları', () => {
    const c = loadConfig({ ...prod, TRUST_PROXY: '1' });
    expect(c.TRUST_PROXY).toBe(1);
    // Zincirin tamamına güvenmek üretimde reddedilir (2.12 bulgu 10)
    expect(() => loadConfig({ ...prod, TRUST_PROXY: 'true' })).toThrow(/TRUST_PROXY/);
    expect(() => loadConfig({ ...prod, TRUST_PROXY: 'evet' })).toThrow();
    expect(c.RATE_LIMIT_PER_MINUTE).toBe(1200);
    expect(loadConfig({}).TRUST_PROXY).toBe(false);
  });

  it('üretimde geliştirme sırları, parolasız Redis ve http adresler reddedilir', () => {
    for (const [override, message] of [
      [{ S3_SECRET_KEY: 'cde-dev-secret' }, /S3 keys/],
      [{ DATABASE_URL: 'postgresql://cde:cde@postgres:5432/cde' }, /DATABASE_URL password/],
      [{ REDIS_URL: 'redis://redis:6379' }, /REDIS_URL has no password/],
      [{ OIDC_ISSUER: 'http://auth.ornek.com/realms/cde' }, /OIDC_ISSUER is not https/],
      [{ S3_PUBLIC_ENDPOINT: 'http://dosya.ornek.com' }, /S3_PUBLIC_ENDPOINT is not https/],
    ] as const)
      expect(() => loadConfig({ ...prod, ...override }), String(message)).toThrow(message);
  });
});
