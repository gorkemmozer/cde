import { Redis } from 'ioredis';

/** Kuyruk adları API ve worker arasında ortak; ileride packages/shared'e taşınabilir. */
export const QUEUES = {
  convert: 'convert',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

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
