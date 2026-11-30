import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const canvas = document.getElementById('c');
const doc = await pdfjs.getDocument({ url: '/pafta.pdf' }).promise;
const page = await doc.getPage(1);
window.page = page;

// scale: zoom; tile: [x, y] viewport içinde ekran büyüklüğünde parça (null = tüm sayfa)
window.render = async (scale, tile = null, w = 1280, h = 800) => {
  const vp = page.getViewport({ scale });
  const t0 = performance.now();
  if (tile) {
    canvas.width = w; canvas.height = h;
    // Sadece istenen bölgeyi çiz: viewport'u kaydır
    await page.render({ canvas, viewport: vp, transform: [1, 0, 0, 1, -tile[0], -tile[1]] }).promise;
  } else {
    canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
    await page.render({ canvas, viewport: vp }).promise;
  }
  return { ms: Math.round(performance.now() - t0), canvas: [canvas.width, canvas.height], page: [Math.round(vp.width), Math.round(vp.height)], rotate: page.rotate };
};
window.ready = true;

import { buildSnapIndex, snap } from './core.mjs';
// Tarayıcıda çıkarma süresi (operatör listesi + segment + indeks)
window.buildIndex = async () => {
  const t0 = performance.now();
  const opList = await page.getOperatorList();
  const t1 = performance.now();
  window.idx = buildSnapIndex(pdfjs, opList);
  return { opListMs: Math.round(t1 - t0), indexMs: Math.round(window.idx.ms), segs: window.idx.segs.length, points: window.idx.points.length };
};
// Ekran pikselinden PDF koordinatına (tile görünümü) ve snap işaretini çiz
window.snapAt = (scale, tile, sx, sy, tolPx = 12) => {
  const vp = page.getViewport({ scale });
  const [px, py] = vp.convertToPdfPoint(sx + tile[0], sy + tile[1]);
  const s = snap(window.idx, px, py, tolPx / scale);
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = '#e8590c'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(sx, sy, tolPx, 0, Math.PI * 2); ctx.setLineDash([4, 3]); ctx.stroke(); ctx.setLineDash([]);
  if (s) {
    const [vx, vy] = vp.convertToViewportPoint(s.x, s.y);
    const x = vx - tile[0], y = vy - tile[1];
    ctx.fillStyle = '#e8590c';
    if (s.kind === 'end') ctx.fillRect(x - 6, y - 6, 12, 12);
    else if (s.kind === 'mid') { ctx.beginPath(); ctx.moveTo(x, y - 8); ctx.lineTo(x + 7, y + 5); ctx.lineTo(x - 7, y + 5); ctx.fill(); }
    else { ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill(); }
  }
  return s && { kind: s.kind };
};
