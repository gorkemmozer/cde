import { describe, expect, it } from 'vitest';
import { textRect } from './text-rect.js';

// Birim viewport: PDF koordinatı = ekran koordinatı
const identity = { convertToViewportPoint: (x: number, y: number) => [x, y] };

describe('textRect', () => {
  it('yatay metin: genişlik x, yükseklik y yönünde', () => {
    expect(textRect([10, 0, 0, 10, 100, 200], 40, identity)).toEqual([100, 200, 140, 210]);
  });

  it('90° döndürülmüş metin (AutoCAD paftası): genişlik y, yükseklik -x yönünde', () => {
    // Gerçek örnek: S108 paftasında "S302" [0, 9.45, -9.43, 0, 71.4, 1949.28], genişlik 27.1
    const [x0, y0, x1, y1] = textRect([0, 9.45, -9.43, 0, 71.4, 1949.28], 27.1, identity);
    expect(x0).toBeCloseTo(61.97);
    expect(x1).toBeCloseTo(71.4);
    expect(y0).toBeCloseTo(1949.28);
    expect(y1).toBeCloseTo(1976.38);
  });
});
