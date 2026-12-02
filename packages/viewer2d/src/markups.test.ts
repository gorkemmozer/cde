import { describe, expect, it } from 'vitest';
import {
  arrowHead,
  boxOf,
  cloudPath,
  dragHandle,
  handles,
  styleForScale,
  thinPath,
  translate,
  type Pt,
} from './markups.js';

describe('işaretleme geometrisi', () => {
  it('kutu iki köşeden, yönden bağımsız', () => {
    expect(boxOf([30, 40], [10, 0])).toEqual({ x: 10, y: 0, w: 20, h: 40 });
  });

  it('bulut her kenarda yaklaşık 2×yarıçap aralıkla dışa bombeli yaylar çizer', () => {
    const d = cloudPath({ x: 0, y: 0, w: 100, h: 40 }, 10);
    const arcs = d.match(/A/g)?.length;
    // 100/20 = 5 yay üstte ve altta, 40/20 = 2 yay yanlarda
    expect(arcs).toBe(14);
    expect(d.startsWith('M0 0')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    // Tüm yaylar saat yönünde (sweep=1): kutunun dışına
    expect(d.match(/A[\d.]+ [\d.]+ 0 0 1 /g)).toHaveLength(14);
    // Küçük kutuda bile kenar başına en az bir yay
    expect(cloudPath({ x: 0, y: 0, w: 4, h: 4 }, 10).match(/A/g)?.length).toBe(4);
  });

  it('ok başı uçtan geriye simetrik kanatlar', () => {
    const [a, b] = arrowHead([0, 0], [100, 0], 10);
    expect(a[0]).toBeCloseTo(100 - 10 * Math.cos(Math.PI / 7));
    expect(a[1]).toBeCloseTo(-b[1]);
    expect(Math.abs(a[1])).toBeGreaterThan(1);
  });

  it('tutamaçlar: çizgide uçlar, kutuda dört köşe, kalemde yok', () => {
    const line = {
      kind: 'line' as const,
      points: [
        [0, 0],
        [10, 5],
      ] as Pt[],
    };
    expect(handles(line)).toEqual([
      [0, 0],
      [10, 5],
    ]);
    const rect = {
      kind: 'rect' as const,
      points: [
        [10, 20],
        [0, 0],
      ] as Pt[],
    };
    expect(handles(rect)).toEqual([
      [0, 0],
      [10, 0],
      [10, 20],
      [0, 20],
    ]);
    expect(
      handles({
        kind: 'pen',
        points: [
          [0, 0],
          [1, 1],
        ],
      }),
    ).toEqual([]);
  });

  it('kutu tutamacı sürüklenince karşı köşe sabit kalır', () => {
    const rect = {
      kind: 'cloud' as const,
      points: [
        [0, 0],
        [10, 20],
      ] as Pt[],
    };
    // sağ alt köşe (2) → karşısı sol üst (0)
    expect(dragHandle(rect, 2, [30, 40])).toEqual([
      [0, 0],
      [30, 40],
    ]);
    // sağ üst köşe (1) → karşısı sol alt
    expect(dragHandle(rect, 1, [15, -5])).toEqual([
      [0, 20],
      [15, -5],
    ]);
    const arrow = {
      kind: 'arrow' as const,
      points: [
        [0, 0],
        [10, 0],
      ] as Pt[],
    };
    expect(dragHandle(arrow, 0, [5, 5])).toEqual([
      [5, 5],
      [10, 0],
    ]);
  });

  it('taşıma tüm noktaları kaydırır', () => {
    expect(
      translate(
        [
          [0, 0],
          [1, 2],
        ],
        3,
        -1,
      ),
    ).toEqual([
      [3, -1],
      [4, 1],
    ]);
  });

  it('kalem izi seyreltilir ve sınırlanır; uçlar korunur', () => {
    const pts = Array.from({ length: 101 }, (_, i): Pt => [i, 0]);
    const thin = thinPath(pts, 5, 1000);
    expect(thin[0]).toEqual([0, 0]);
    expect(thin[thin.length - 1]).toEqual([100, 0]);
    expect(thin.length).toBe(21);
    const capped = thinPath(pts, 0, 10);
    expect(capped).toHaveLength(10);
    expect(capped[9]).toEqual([100, 0]);
  });

  it('ekran kalınlığı/yazı boyutu çizim ölçeğine bölünerek sayfa noktasına çevrilir', () => {
    const style = { stroke: '#000000', width: 2, fill: null, fontSize: 14 };
    expect(styleForScale(style, 0.25)).toEqual({ ...style, width: 8, fontSize: 56 });
    expect(styleForScale(style, 3).width).toBe(0.667);
  });
});
