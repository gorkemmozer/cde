// Spike: PDF'ten vektör segmentleri ve snap noktaları çıkarır; süre, sayı ve doğruluk ölçer.
import { readFileSync, writeFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import Flatbush from 'flatbush';

const { OPS } = pdfjs;
const D = { moveTo: 0, lineTo: 1, curveTo: 2, quadraticCurveTo: 3, closePath: 4 };
const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

export async function extract(file) {
  const t = { start: performance.now() };
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(file)), verbosity: 0 }).promise;
  const page = await doc.getPage(1);
  const opList = await page.getOperatorList();
  t.opList = performance.now();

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

  const text = await page.getTextContent();
  t.text = performance.now();

  return { page, view: page.view, ops: fnArray.length, rawSegs: segs.length, curves, segs: uniq, points, segIndex, ptIndex, text, t };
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

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2];
  const r = await extract(file);
  const ms = (a, b) => (r.t[b] - r.t[a]).toFixed(0) + ' ms';
  const [x0, y0, x1, y1] = r.view;
  const PT_MM = 25.4 / 72;
  console.log(`sayfa ${((x1 - x0) * PT_MM).toFixed(0)}×${((y1 - y0) * PT_MM).toFixed(0)} mm, ${r.ops} operatör`);
  console.log(`süre: operatör listesi ${ms('start', 'opList')}, segmentler ${ms('opList', 'segments')}, indeks ${ms('segments', 'index')}, metin ${ms('index', 'text')}`);
  console.log(`segment: ham ${r.rawSegs}, tekil ${r.segs.length} (eğri ${r.curves}); snap noktası ${r.points.length}`);
  console.log(`bellek: heap ${(process.memoryUsage().heapUsed / 1048576).toFixed(0)} MB`);

  // Snap sorgu hızı: 10.000 rastgele sorgu
  let hits = 0; const q0 = performance.now();
  for (let i = 0; i < 10000; i++) if (snap(r, x0 + Math.random() * (x1 - x0), y0 + Math.random() * (y1 - y0), 3)) hits++;
  console.log(`snap sorgusu: ${((performance.now() - q0) / 10000 * 1000).toFixed(1)} µs/sorgu, isabet %${(hits / 100).toFixed(0)}`);

  // Doğruluk: sayısal ölçü yazıları ↔ yakınındaki yatay/dikey çizgilerin 1/100 ölçekli boyu
  const SCALE = 100;
  const nums = r.text.items.filter((it) => /^\d{2,5}(\.\d)?$/.test(it.str.trim()));
  let matched = 0; const examples = []; const misses = [];
  for (const it of nums) {
    const v = parseFloat(it.str); const [tx, ty] = [it.transform[4], it.transform[5]];
    const cand = r.segIndex.search(tx - 40, ty - 40, tx + 40, ty + 40).map((i) => r.segs[i]);
    const hit = cand.find(([a, b, c, d]) => {
      const hv = Math.abs(a - c) < 0.05 || Math.abs(b - d) < 0.05;
      const real = Math.hypot(c - a, d - b) * PT_MM * SCALE;
      return hv && Math.abs(real - v) <= Math.max(1, v * 0.005);
    });
    if (hit) { matched++; if (examples.length < 6) examples.push(`${it.str} mm ↔ ${(Math.hypot(hit[2] - hit[0], hit[3] - hit[1]) * PT_MM * SCALE).toFixed(1)} mm`); }
    else if (misses.length < 8) misses.push(it.str);
  }
  console.log(`ölçü yazısı ${nums.length}, eşleşen ${matched} (%${(matched / nums.length * 100).toFixed(0)}); örnek: ${examples.join(' | ')}`);
  console.log(`eşleşmeyen örnekler: ${misses.join(', ')}`);
  writeFileSync('out-summary.json', JSON.stringify({ segs: r.segs.length, points: r.points.length }));
}
