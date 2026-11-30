/** Kuyruk adları API ve worker arasında ortak; ileride packages/shared'e taşınabilir. */
export const QUEUES = {
  convert: 'convert',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export function redisConnectionFromUrl(url: string) {
  const u = new URL(url);
  if (u.protocol !== 'redis:' && u.protocol !== 'rediss:') {
    throw new Error(`Geçersiz Redis URL protokolü: ${u.protocol}`);
  }
  return {
    host: u.hostname,
    port: u.port ? Number(u.port) : 6379,
    ...(u.password ? { password: decodeURIComponent(u.password) } : {}),
    ...(u.protocol === 'rediss:' ? { tls: {} } : {}),
    // BullMQ worker'ları için zorunlu
    maxRetriesPerRequest: null,
  };
}
