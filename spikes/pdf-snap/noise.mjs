import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readFileSync } from 'node:fs';
import { extract } from './extract.mjs';
const file = process.argv[2];
const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(file)), verbosity: 0 }).promise;
const ops = await (await doc.getPage(1)).getOperatorList();
const count = (op) => ops.fnArray.filter((f) => f === op).length;
console.log(`setDash: ${count(pdfjs.OPS.setDash)}, showText: ${count(pdfjs.OPS.showText)}, stroke path: ${ops.argsArray.filter((a, i) => ops.fnArray[i] === pdfjs.OPS.constructPath && a[0] === pdfjs.OPS.stroke).length}`);
// Kısa segment oranı (kesik çizgi parçaları / çizgiye dönmüş yazı)
const r = await extract(file);
const PT_MM = 25.4 / 72;
const lens = r.segs.map(([a, b, c, d]) => Math.hypot(c - a, d - b) * PT_MM);
const short = lens.filter((l) => l < 1.5).length;
console.log(`segment ${lens.length}; kağıtta 1,5 mm'den kısa: ${short} (%${((short / lens.length) * 100).toFixed(0)})`);
// Eş doğrusal parçaları birleştirme: aynı doğru üzerinde ve aralarında < 3 mm boşluk olanlar
const key = ([a, b, c, d]) => { const ang = Math.atan2(d - b, c - a); const t = ((ang % Math.PI) + Math.PI) % Math.PI; const n = [-Math.sin(t), Math.cos(t)]; return `${t.toFixed(3)}|${(a * n[0] + b * n[1]).toFixed(1)}`; };
const groups = new Map();
for (const s of r.segs) { const k = key(s); (groups.get(k) ?? groups.set(k, []).get(k)).push(s); }
let merged = 0;
for (const [k, list] of groups) {
  const t = parseFloat(k); const dir = [Math.cos(t), Math.sin(t)];
  const iv = list.map(([a, b, c, d]) => { const u1 = a * dir[0] + b * dir[1], u2 = c * dir[0] + d * dir[1]; return [Math.min(u1, u2), Math.max(u1, u2)]; }).sort((p, q) => p[0] - q[0]);
  let cur = null;
  for (const [s, e] of iv) { if (cur && s - cur[1] < 3 / PT_MM) cur[1] = Math.max(cur[1], e); else { merged++; cur = [s, e]; } }
}
console.log(`eş doğrusal birleştirme sonrası çizgi sayısı: ${merged} (önce ${r.segs.length})`);
