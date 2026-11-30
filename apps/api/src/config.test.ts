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
});
