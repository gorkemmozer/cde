import Flatbush from 'flatbush';

export function buildSnapIndex(pdfjs, opList) {
  const t = { start: performance.now() };
  const { OPS } = pdfjs;
  const D = { moveTo: 0, lineTo: 1, curveTo: 2, quadraticCurveTo: 3, closePath: 4 };
  const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
  const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const segs = []; // [x1,y1,x2,y2] PDF punto, y yukarı
  let curves = 0;
  const { fnArray, argsArray } = opList;
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i], args = argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = mul(ctm, args);
    else if (fn === OPS.constructPath) {
      const [op, [data]] = args;
      if (op === OPS.endPath || !data) continue; // yalnızca kırpma yolu, çizilmez
      let cx = 0, cy = 0, sx = 0, sy = 0;
      for (let k = 0; k < data.length; ) {
        switch (data[k++]) {
          case D.moveTo: cx = sx = data[k++]; cy = sy = data[k++]; break;
          case D.lineTo: { const x = data[k++], y = data[k++]; segs.push([...apply(ctm, cx, cy), ...apply(ctm, x, y)]); cx = x; cy = y; break; }
          case D.curveTo: { k += 4; const x = data[k++], y = data[k++]; curves++; segs.push([...apply(ctm, cx, cy), ...apply(ctm, x, y)]); cx = x; cy = y; break; }
          case D.quadraticCurveTo: { k += 2; const x = data[k++], y = data[k++]; curves++; cx = x; cy = y; break; }
          case D.closePath: if (cx !== sx || cy !== sy) segs.push([...apply(ctm, cx, cy), ...apply(ctm, sx, sy)]); cx = sx; cy = sy; break;
        }
      }
    }
  }
  t.segments = performance.now();

  // Tekrarları ve sıfır uzunlukları ele
  const seen = new Set();
  const uniq = [];
  for (const s of segs) {
    const len = Math.hypot(s[2] - s[0], s[3] - s[1]);
    if (len < 0.01) continue;
    const a = s.map((v) => Math.round(v * 100));
    const key = a[0] < a[2] || (a[0] === a[2] && a[1] <= a[3]) ? a.join() : [a[2], a[3], a[0], a[1]].join();
    if (!seen.has(key)) { seen.add(key); uniq.push(s); }
  }

  // Snap noktaları: uç + orta noktalar (tekil)
  const pts = new Map();
  const addPt = (x, y, kind) => { const k = `${Math.round(x * 100)},${Math.round(y * 100)}`; if (!pts.has(k)) pts.set(k, [x, y, kind]); };
  for (const [x1, y1, x2, y2] of uniq) { addPt(x1, y1, 'end'); addPt(x2, y2, 'end'); addPt((x1 + x2) / 2, (y1 + y2) / 2, 'mid'); }
  const points = [...pts.values()];

  const segIndex = new Flatbush(uniq.length);
  for (const [x1, y1, x2, y2] of uniq) segIndex.add(Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2));
  segIndex.finish();
  const ptIndex = new Flatbush(points.length);
  for (const [x, y] of points) ptIndex.add(x, y, x, y);
  ptIndex.finish();
  t.index = performance.now();

  return { segs: uniq, points, segIndex, ptIndex, ms: performance.now() - t.start };
}

// Snap: önce yakın nokta (uç/orta), yoksa en yakın segment üzerindeki izdüşüm
export function snap(r, x, y, tol) {
  const [pi] = r.ptIndex.neighbors(x, y, 1, tol);
  if (pi !== undefined) { const [px, py, kind] = r.points[pi]; return { kind, x: px, y: py }; }
  let best = null;
  for (const si of r.segIndex.search(x - tol, y - tol, x + tol, y + tol)) {
    const [x1, y1, x2, y2] = r.segs[si];
    const dx = x2 - x1, dy = y2 - y1;
    const u = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
    const px = x1 + u * dx, py = y1 + u * dy, d = Math.hypot(px - x, py - y);
    if (d <= tol && (!best || d < best.d)) best = { kind: 'edge', x: px, y: py, d };
  }
  return best;
}

