import { Redis } from 'ioredis';

export function createRedis(url: string): Redis {
  // Sağlık kontrolü hızlı hata versin diye çevrimdışı kuyruk kapalı.
  return new Redis(url, { lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 1 });
}
