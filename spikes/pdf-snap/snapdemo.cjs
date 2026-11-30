const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:5181/'); await p.waitForFunction(() => window.ready, null, { timeout: 30000 });
  console.log('TARAYICIDA İNDEKS', JSON.stringify(await p.evaluate(() => window.buildIndex())));
  console.log('TARAYICIDA İNDEKS (2.)', JSON.stringify(await p.evaluate(() => window.buildIndex())));
  const tile = [18400, 7300];
  await p.evaluate((t) => window.render(8.0, t), tile);
  // Kolon köşesi yakını, kesikli çizgi üstü, ölçü tiki yakını
  for (const [x, y] of [[476, 592], [700, 470], [210, 595], [900, 380]]) console.log('SNAP', x, y, JSON.stringify(await p.evaluate(([x, y, t]) => window.snapAt(8.0, t, x, y), [x, y, tile])));
  await p.screenshot({ path: '/tmp/claude-0/-home-user-cde/069b57a4-4116-5d23-a97b-adfb3f3c3667/scratchpad/pdf-snap.png' });
  console.log('HATALAR', errs.slice(0, 3)); await b.close();
})();
