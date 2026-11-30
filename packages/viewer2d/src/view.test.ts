import { describe, expect, it } from 'vitest';
import { fitView, MAX_SCALE, pan, visibleRect, zoomAt } from './view.js';

describe('görünüm', () => {
  it('yatay paftayı genişliğe sığdırır ve dikeyde ortalar', () => {
    const v = fitView(1000, 500, 1032, 1000, 16);
    expect(v.scale).toBe(1);
    expect(v.offsetX).toBe(16);
    expect(v.offsetY).toBe(250);
  });

  it('imleç altındaki nokta zoom sonrası yerinde kalır', () => {
    const v = { scale: 2, offsetX: 10, offsetY: 20 };
    const z = zoomAt(v, 1.5, 300, 200);
    const before = { x: (300 - v.offsetX) / v.scale, y: (200 - v.offsetY) / v.scale };
    expect(before.x * z.scale + z.offsetX).toBeCloseTo(300);
    expect(before.y * z.scale + z.offsetY).toBeCloseTo(200);
  });

  it('ölçek sınırları aşılmaz', () => {
    expect(zoomAt({ scale: 30, offsetX: 0, offsetY: 0 }, 10, 0, 0).scale).toBe(MAX_SCALE);
  });

  it('kaydırma ofsete eklenir', () => {
    expect(pan({ scale: 1, offsetX: 5, offsetY: 5 }, -3, 4)).toEqual({
      scale: 1,
      offsetX: 2,
      offsetY: 9,
    });
  });

  it('görünen bölge ekrana kırpılır; ekran dışındaysa null', () => {
    expect(visibleRect({ scale: 2, offsetX: -100, offsetY: 50 }, 1000, 1000, 800, 600)).toEqual({
      x: 0,
      y: 50,
      w: 800,
      h: 550,
    });
    expect(visibleRect({ scale: 1, offsetX: 900, offsetY: 0 }, 100, 100, 800, 600)).toBeNull();
  });
});
