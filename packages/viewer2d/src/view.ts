/**
 * 2B görünüm durumu: sayfa koordinatı (PDF punto, döndürülmüş viewport ölçeğinde 1) → ekran.
 * ekran = sayfa * scale + offset
 */
export interface View {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export const MIN_SCALE = 0.02;
export const MAX_SCALE = 40;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Sayfayı kenar boşluğuyla ekrana sığdırır ve ortalar. */
export function fitView(
  pageW: number,
  pageH: number,
  viewW: number,
  viewH: number,
  margin = 16,
): View {
  const scale = clamp(
    Math.min((viewW - 2 * margin) / pageW, (viewH - 2 * margin) / pageH),
    MIN_SCALE,
    MAX_SCALE,
  );
  return { scale, offsetX: (viewW - pageW * scale) / 2, offsetY: (viewH - pageH * scale) / 2 };
}

/** Ekrandaki (x, y) noktası sabit kalacak şekilde ölçeği `factor` ile değiştirir. */
export function zoomAt(view: View, factor: number, x: number, y: number): View {
  const scale = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE);
  const k = scale / view.scale;
  return { scale, offsetX: x - (x - view.offsetX) * k, offsetY: y - (y - view.offsetY) * k };
}

export function pan(view: View, dx: number, dy: number): View {
  return { ...view, offsetX: view.offsetX + dx, offsetY: view.offsetY + dy };
}

/** Sayfanın ekranda görünen bölgesi (ekran pikseli, kırpılmış); hiç görünmüyorsa null. */
export function visibleRect(
  view: View,
  pageW: number,
  pageH: number,
  viewW: number,
  viewH: number,
) {
  const x0 = Math.max(0, view.offsetX);
  const y0 = Math.max(0, view.offsetY);
  const x1 = Math.min(viewW, view.offsetX + pageW * view.scale);
  const y1 = Math.min(viewH, view.offsetY + pageH * view.scale);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
