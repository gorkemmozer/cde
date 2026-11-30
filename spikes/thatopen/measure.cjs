const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('http://localhost:5180/');
  await page.waitForFunction(() => window.spikeReady);
  await page.evaluate(() => window.spike.load('BULGARYBAR_2026-07-10'));
  await page.evaluate(() => { window.spike.world.renderer.showLogo = false; });
  await page.waitForTimeout(1000);
  // Kolonun (x=533) üst ve alt ucuna yakın iki nokta: fareyle tıklayıp ölçü çiz
  const pts = [[534, 175], [534, 628]];
  for (const [x, y] of pts) {
    await page.mouse.move(x - 5, y - 5); await page.mouse.move(x, y, { steps: 5 });
    await page.waitForTimeout(400);
    await page.mouse.dblclick(x, y);
    await page.waitForTimeout(400);
  }
  const res = await page.evaluate(() => [...window.spike.lengths.list].map((l) => ({ value: l.value, units: window.spike.lengths.units })));
  console.log('ÖLÇÜLER', JSON.stringify(res));
  await page.screenshot({ path: '/tmp/claude-0/-home-user-cde/069b57a4-4116-5d23-a97b-adfb3f3c3667/scratchpad/olcu.png' });
  await page.evaluate(() => window.spike.clip(-1.5));
  await page.waitForTimeout(800);
  await page.screenshot({ path: '/tmp/claude-0/-home-user-cde/069b57a4-4116-5d23-a97b-adfb3f3c3667/scratchpad/kesit.png' });
  console.log('HATALAR', errors.slice(0, 5));
  await browser.close();
})();
