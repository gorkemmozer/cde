import { describe, expect, it } from 'vitest';
import { createTaskQueue } from './queue.js';

describe('createTaskQueue', () => {
  it('aynı anda en fazla limit kadar görev çalışır, biten yerine sıradaki başlar', async () => {
    const q = createTaskQueue(2);
    const resolvers: (() => void)[] = [];
    const started: number[] = [];
    for (let i = 0; i < 5; i++)
      q.push(() => {
        started.push(i);
        return new Promise<void>((r) => resolvers.push(r));
      });
    expect(started).toEqual([0, 1]);
    expect(q.waiting).toBe(3);
    resolvers[0]?.();
    await new Promise((r) => setTimeout(r, 0));
    expect(started).toEqual([0, 1, 2]);
    expect(q.running).toBe(2);
  });

  it('hata veren görev kuyruğu durdurmaz', async () => {
    const q = createTaskQueue(1);
    const done: string[] = [];
    q.push(() => Promise.reject(new Error('x')));
    q.push(async () => {
      done.push('ikinci');
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(done).toEqual(['ikinci']);
  });
});
