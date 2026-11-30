import { Redis } from 'ioredis';

/**
 * BullMQ 6, ESM ortamında bağlantı ayarı yerine hazır bir istemci ister.
 * `maxRetriesPerRequest: null` BullMQ worker'ları için zorunludur.
 */
export function createRedis(url: string): Redis {
  const protocol = new URL(url).protocol;
  if (protocol !== 'redis:' && protocol !== 'rediss:') {
    throw new Error(`Geçersiz Redis URL protokolü: ${protocol}`);
  }
  return new Redis(url, { maxRetriesPerRequest: null, lazyConnect: true });
}
