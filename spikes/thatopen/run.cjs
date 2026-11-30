const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://localhost:5180/');
  await page.waitForFunction(() => window.spikeReady, null, { timeout: 30000 });
  const name = process.argv[2];
  const load = await page.evaluate((n) => window.spike.load(n), name);
  console.log('YÜKLEME', JSON.stringify(load));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: '/tmp/claude-0/-home-user-cde/069b57a4-4116-5d23-a97b-adfb3f3c3667/scratchpad/' + name + '.png' });
  // Ekranda birkaç noktada seçim dene
  for (const [x, y] of [[510, 545], [490, 600], [585, 600]]) {
    const r = await page.evaluate(([x, y]) => window.spike.pick(x, y), [x, y]);
    console.log('SEÇİM', x, y, JSON.stringify(r));
  }
  for (const [x, y] of [[510, 545], [490, 600]]) console.log('SNAP', x, y, JSON.stringify(await page.evaluate(([x, y]) => window.spike.snap(x, y, [0, 1]), [x, y])));
  const fps = await page.evaluate(() => window.spike.fps(3000));
  console.log('FPS (yazılım GPU)', fps.toFixed(1));


  const mem = await page.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null);
  console.log('JS heap MB', mem);
  console.log('HATALAR', errors.slice(0, 5));
  await browser.close();
})();
