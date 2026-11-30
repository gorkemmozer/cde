// Spike: Node'da IFC -> Fragments dönüşümü; süre, bellek, çıktı boyutu ölçer.
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import * as FRAGS from '@thatopen/fragments';

const files = process.argv.slice(2);
mkdirSync('out', { recursive: true });

for (const file of files) {
  const t0 = performance.now();
  const importer = new FRAGS.IfcImporter();
  importer.wasm = { path: resolve('node_modules/web-ifc') + '/', absolute: true };
  let peakRss = 0;
  const timer = setInterval(() => (peakRss = Math.max(peakRss, process.memoryUsage().rss)), 100);
  let lastPct = -1;
  const bytes = await importer.process({
    bytes: new Uint8Array(readFileSync(file)),
    progressCallback: (p) => {
      const pct = Math.floor(p * 10) * 10;
      if (pct !== lastPct) { lastPct = pct; process.stdout.write(`${pct}% `); }
    },
  });
  clearInterval(timer);
  const out = `out/${basename(file, '.ifc')}.frag`;
  writeFileSync(out, bytes);
  const s = (performance.now() - t0) / 1000;
  console.log(`\n${basename(file)}: ${(statSync(file).size / 1048576).toFixed(1)} MB -> ${(bytes.length / 1048576).toFixed(2)} MB frag, ${s.toFixed(1)} sn, tepe RSS ${(peakRss / 1048576).toFixed(0)} MB`);
}
