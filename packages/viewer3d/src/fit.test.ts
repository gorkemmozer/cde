import { Box3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { robustBounds } from './fit.js';

const box = (x: number, y: number, z: number, s = 1) =>
  new Box3(new Vector3(x, y, z), new Vector3(x + s, y + s, z + s));

describe('robustBounds', () => {
  const grid = Array.from({ length: 100 }, (_, i) => box(i % 10, Math.floor(i / 10), 0));

  it('uzaktaki tek tük elemanları dışlar', () => {
    const b = robustBounds([...grid, box(5000, 5000, 0), box(-3000, 40, 0)]);
    expect(b.max.x).toBeLessThan(20);
    expect(b.min.x).toBeGreaterThan(-5);
  });

  it('aykırı yoksa tüm modeli kapsar', () => {
    const b = robustBounds(grid);
    expect(b.min.toArray()).toEqual([0, 0, 0]);
    expect(b.max.toArray()).toEqual([10, 10, 1]);
  });

  it('az elemanlı modelde her şeyi kapsar (aykırı ayırt edilemez)', () => {
    const b = robustBounds([box(0, 0, 0), box(100, 0, 0)]);
    expect(b.max.x).toBe(101);
  });

  it('boş kutuları yok sayar', () => {
    expect(robustBounds([new Box3(), box(1, 1, 1)]).min.toArray()).toEqual([1, 1, 1]);
  });
});
