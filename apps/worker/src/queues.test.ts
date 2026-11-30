import { describe, expect, it } from 'vitest';
import { redisConnectionFromUrl } from './queues.js';

describe('redisConnectionFromUrl', () => {
  it('host, port ve parolayı ayrıştırır', () => {
    expect(redisConnectionFromUrl('redis://:s%40fe@redis:6380')).toEqual({
      host: 'redis',
      port: 6380,
      password: 's@fe',
      maxRetriesPerRequest: null,
    });
  });

  it('varsayılan portu kullanır', () => {
    expect(redisConnectionFromUrl('redis://localhost').port).toBe(6379);
  });

  it('redis olmayan protokolü reddeder', () => {
    expect(() => redisConnectionFromUrl('http://localhost')).toThrow();
  });
});
