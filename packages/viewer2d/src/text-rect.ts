/** `convertToViewportPoint` yapan herhangi bir viewport (pdf.js PageViewport). */
export interface PointConverter {
  convertToViewportPoint(x: number, y: number): number[];
}

/**
 * pdf.js metin öğesinin ekran (viewport, ölçek 1) sınır kutusu. Metin PDF'te döndürülmüş olabilir
 * (AutoCAD çıktılarında yaygın): yön (a, b) ve yukarı (c, d) vektörleriyle dört köşe hesaplanır.
 * @param transform metin matrisi [a, b, c, d, e, f]
 * @param width metin yönündeki uzunluk (PDF birimi)
 */
export function textRect(
  transform: readonly number[],
  width: number,
  vp: PointConverter,
): [number, number, number, number] {
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = transform;
  const len = Math.hypot(a, b) || 1;
  const dir = [(a / len) * width, (b / len) * width];
  const corners = [
    [e, f],
    [e + (dir[0] ?? 0), f + (dir[1] ?? 0)],
    [e + c, f + d],
    [e + (dir[0] ?? 0) + c, f + (dir[1] ?? 0) + d],
  ].map(([x, y]) => vp.convertToViewportPoint(x ?? 0, y ?? 0));
  const xs = corners.map((p) => p[0] ?? 0);
  const ys = corners.map((p) => p[1] ?? 0);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
