// Doğruluk: ölçü yazısı (cm) ↔ yazıyı çevreleyen iki tik işareti arası mesafe × 1/100 ölçek.
import { extract } from './extract.mjs';

const r = await extract(process.argv[2]);
const PT_CM = 2.54 / 72; // 1 pt = 0.03528 cm (kağıt)
const SCALE = 100;

// Tik: kısa (2–8 pt), ~45° eğik segment; merkezini al
const ticks = [];
for (const [x1, y1, x2, y2] of r.segs) {
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
  const ang = Math.abs((Math.atan2(dy, dx) * 180) / Math.PI) % 90;
  if (len > 2 && len < 8 && Math.abs(ang - 45) < 5) ticks.push([(x1 + x2) / 2, (y1 + y2) / 2]);
}

const nums = r.text.items.filter((it) => /^\d{1,5}(\.\d+)?$/.test(it.str.trim()) && it.width > 0);
let checked = 0, ok = 0;
const errs = [], bad = [], pairs = [];
for (const it of nums) {
  const [a, b] = it.transform; const n = Math.hypot(a, b); const dir = [a / n, b / n];
  const c = [it.transform[4] + dir[0] * it.width / 2, it.transform[5] + dir[1] * it.width / 2];
  // Yazının çevresindeki tikler; yazı yönünde konum (u) ve dik uzaklık (v)
  const near = ticks
    .map(([x, y]) => ({ u: (x - c[0]) * dir[0] + (y - c[1]) * dir[1], v: -(x - c[0]) * dir[1] + (y - c[1]) * dir[0] }))
    .filter((t) => Math.abs(t.v) < 12 && Math.abs(t.u) < 600);
  // Aynı ölçü çizgisi: v değerleri birbirine yakın; yazının solundaki en yakın ve sağındaki en yakın tik
  const left = near.filter((t) => t.u < 0).sort((p, q) => q.u - p.u)[0];
  const right = near.filter((t) => t.u > 0 && left && Math.abs(t.v - left.v) < 0.5).sort((p, q) => p.u - q.u)[0];
  if (!left || !right) continue;
  checked++;
  const measured = (right.u - left.u) * PT_CM * SCALE;
  const value = parseFloat(it.str);
  pairs.push({ value, measured, str: it.str });
  const err = measured - value;
  if (Math.abs(err) <= Math.max(0.5, value * 0.005)) { ok++; errs.push(Math.abs(err) / value); }
  else if (bad.length < 10) bad.push(`${it.str}→${measured.toFixed(1)}`);
}
const mean = errs.reduce((s, e) => s + e, 0) / errs.length;
console.log(`tik ${ticks.length}, sayısal yazı ${nums.length}, iki tik arasında olan ${checked}`);
console.log(`±%0,5 içinde: ${ok}/${checked} (%${((ok / checked) * 100).toFixed(1)}), eşleşenlerde ortalama hata %${(mean * 100).toFixed(3)}, en büyük %${(Math.max(...errs) * 100).toFixed(3)}`);
console.log(`eşleşmeyenlerden örnek (yazı→ölçülen cm): ${bad.join(', ')}`);

// Oran dağılımı ve tek ölçüyle kalibrasyon
const ratios = pairs.filter((p) => p.value >= 50).map((p) => p.measured / p.value).sort((a, b) => a - b);
const med = ratios[Math.floor(ratios.length / 2)];
const within = (k) => ratios.filter((x) => Math.abs(x - med) <= k * med).length;
console.log(`oran (ölçülen/yazı, ≥50 cm): medyan ${med.toFixed(5)}; medyanın ±%0,5'inde ${within(0.005)}/${ratios.length}, ±%2'sinde ${within(0.02)}`);
// Kullanıcı kalibrasyonu: 1A–1B "769" ölçüsü bilinen ölçü olarak seçilir
const ref = pairs.find((p) => p.str === '769');
const k = ref.value / ref.measured;
let good = 0, total = 0, maxE = 0, sumE = 0; const worst = [];
for (const p of pairs) {
  if (p.value < 50) continue;
  const corr = p.measured * k; const e = Math.abs(corr - p.value) / p.value;
  if (Math.abs(p.measured / p.value - med) > 0.02 * med) continue; // farklı ölçek/yanlış eşleşme
  total++; maxE = Math.max(maxE, e); sumE += e; if (e <= 0.005) good++; else worst.push(`${p.str}→${corr.toFixed(1)}`);
}
console.log(`kalibrasyon (769 cm referans, k=${k.toFixed(5)}): ±%0,5 içinde ${good}/${total} (%${(good / total * 100).toFixed(1)})`);
console.log(`kalibrasyon sonrası %0,5 dışı örnek: ${worst.slice(0, 10).join(', ')}`);
console.log(`kalibrasyon sonrası hata: ortalama %${(sumE / total * 100).toFixed(3)}, en büyük %${(maxE * 100).toFixed(3)}`);
