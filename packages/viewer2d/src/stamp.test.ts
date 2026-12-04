import { describe, expect, it } from 'vitest';
import { dragHandle, handles } from './markups.js';

describe('damga', () => {
  it('boyutlandırma tutamacı yok; tutamaç sürüklemek noktaları değiştirmez', () => {
    const shape = {
      kind: 'stamp' as const,
      points: [
        [10, 10],
        [90, 50],
      ] as [number, number][],
    };
    expect(handles(shape)).toEqual([]);
    expect(dragHandle(shape, 0, [0, 0])).toEqual(shape.points);
  });
});
