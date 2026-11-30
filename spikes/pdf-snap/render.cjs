const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto('http://localhost:5181/'); await p.waitForFunction(() => window.ready, null, { timeout: 30000 });
  for (const [label, s, tile] of [['sığdır (0.25)', 0.25, null], ['sığdır tekrar', 0.25, null], ['4x tam sayfa (1.0)', 1.0, null], ['16x tile (4.0)', 4.0, [9000, 3500]], ['32x tile (8.0)', 8.0, [18400, 7300]]]) {
    const r = await p.evaluate(([s, t]) => window.render(s, t), [s, tile]);
    console.log(label.padEnd(20), JSON.stringify(r));
  }
  await p.screenshot({ path: '/tmp/claude-0/-home-user-cde/069b57a4-4116-5d23-a97b-adfb3f3c3667/scratchpad/pdf-tile-32x.png' });
  console.log('HATALAR', errs.slice(0, 3)); await b.close();
})();
