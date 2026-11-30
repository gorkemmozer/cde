import { Box3, Vector3 } from 'three';

const quantile = (sorted: number[], q: number) =>
  sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))] ?? 0;

/**
 * Modelin "asıl" sınır kutusu: eleman merkezlerinin her eksende [q, 1-q] yüzdelik aralığı dışında
 * kalan aykırı elemanlar (ör. Tekla'da uzakta unutulmuş nesneler) hesaba katılmaz.
 * Az elemanlı modellerde tüm kutuların birleşimi döner.
 */
export function robustBounds(boxes: readonly Box3[], q = 0.02): Box3 {
  const valid = boxes.filter((b) => !b.isEmpty());
  const all = valid.reduce((acc, b) => acc.union(b), new Box3());
  if (valid.length < 20) return all;

  const centers = valid.map((b) => b.getCenter(new Vector3()));
  const range = (['x', 'y', 'z'] as const).map((axis) => {
    const values = centers.map((c) => c[axis]).sort((a, b) => a - b);
    const lo = quantile(values, q);
    const hi = quantile(values, 1 - q);
    const margin = (hi - lo) * 0.1;
    return [lo - margin, hi + margin] as const;
  });
  const inside = (c: Vector3) =>
    (['x', 'y', 'z'] as const).every((axis, i) => {
      const [lo, hi] = range[i] as readonly [number, number];
      return c[axis] >= lo && c[axis] <= hi;
    });
  const kept = valid.filter((_, i) => inside(centers[i] as Vector3));
  return kept.length > 0 ? kept.reduce((acc, b) => acc.union(b), new Box3()) : all;
}
