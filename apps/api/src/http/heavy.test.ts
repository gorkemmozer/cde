import { describe, expect, it } from 'vitest';
import { createHeavyGate } from './heavy.js';

describe('createHeavyGate (2.12 bulgu 4)', () => {
  it('kişi başına ve toplam sınır; bırakma bir kez sayılır', () => {
    const g = createHeavyGate({ perUser: 1, total: 2 });
    const a = g.acquire('a');
    expect(() => g.acquire('a')).toThrow(/already running/);
    const b = g.acquire('b');
    expect(() => g.acquire('c')).toThrow(/busy/);
    a();
    a(); // ikinci bırakma etkisiz
    const c = g.acquire('c');
    expect(() => g.acquire('d')).toThrow(/busy/);
    b();
    c();
    expect(() => g.acquire('a')).not.toThrow();
  });
});
