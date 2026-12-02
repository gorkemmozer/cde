import { describe, expect, it } from 'vitest';
import { rotateNorm, unrotateNorm, type Rotation } from './pins.js';

describe('pin koordinatları', () => {
  it('saat yönünde döndürme: sol üst köşe', () => {
    expect(rotateNorm(0, 0, 90)).toEqual([1, 0]);
    expect(rotateNorm(0, 0, 180)).toEqual([1, 1]);
    expect(rotateNorm(0, 0, 270)).toEqual([0, 1]);
    // sağ üst köşe 90°'de sağ alta gider
    expect(rotateNorm(1, 0, 90)).toEqual([1, 1]);
  });

  it('ters dönüşüm her açıda başlangıç noktasını verir', () => {
    for (const r of [0, 90, 180, 270] as Rotation[]) {
      const [x, y] = rotateNorm(0.2, 0.7, r);
      const [u, v] = unrotateNorm(x, y, r);
      expect(u).toBeCloseTo(0.2);
      expect(v).toBeCloseTo(0.7);
    }
  });
});
