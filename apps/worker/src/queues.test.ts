import { describe, expect, it } from 'vitest';
import { createRedis } from './queues.js';

describe('createRedis', () => {
  it("URL'deki host, port ve parolayı kullanır", () => {
    const redis = createRedis('redis://:s%40fe@redis:6380');
    expect(redis.options).toMatchObject({
      host: 'redis',
      port: 6380,
      password: 's@fe',
      maxRetriesPerRequest: null,
    });
    redis.disconnect();
  });

  it('redis olmayan protokolü reddeder', () => {
    expect(() => createRedis('http://localhost')).toThrow();
  });
});
