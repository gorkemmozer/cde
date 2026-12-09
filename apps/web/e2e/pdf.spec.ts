import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

test.describe.configure({ mode: 'serial' });

const PDF3 = fileURLToPath(new URL('../../../samples/cok-sayfali-3.pdf', import.meta.url));
let project: { id: string };
let page: Page;

/** Canvas'ta sayfa çizilmiş mi: beyaz olmayan, koyu (çizgi) piksel oranı */
const inkRatio = (p: Page): Promise<number> =>
  p.evaluate(() => {
    const c = document.querySelector(
      '[data-testid="pdf-canvas"] canvas',
    ) as HTMLCanvasElement | null;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return 0;
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let dark = 0;
    // Mürekkep: arka plan grisi (#868e96) ve boş kâğıt dışındaki her piksel. Küçük ölçekte ince
    // çizgiler yumuşatılıp açık griye döner; "koyu piksel" ölçütü CI'da tutmadı (roadmap §5.13)
    for (let i = 0; i < d.length; i += 16) {
      const [r = 0, g = 0, b = 0] = [d[i], d[i + 1], d[i + 2]];
      const background = Math.abs(r - 134) < 3 && Math.abs(g - 142) < 3 && Math.abs(b - 150) < 3;
      if (!background && r < 245) dark++;
    }
    return dark / (d.length / 16);
  });

/** Arama vurgusu (sarı/kırmızı yarı saydam) piksellerinin oranı */
const highlightRatio = (p: Page) =>
  p.evaluate(() => {
    const c = document.querySelector(
      '[data-testid="pdf-canvas"] canvas',
    ) as HTMLCanvasElement | null;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return 0;
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      const [r = 0, g = 0, b = 0] = [d[i], d[i + 1], d[i + 2]];
      if (r > 200 && r - b > 50 && g < 235) n++;
    }
    return n / (d.length / 4);
  });

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext({ viewport: { width: 1400, height: 800 } })).newPage();
  await login(page, 'admin');
  await expect(page.getByTestId('current-user')).toBeVisible();
  project = await api(page, 'POST', '/projects', {
    name: 'E2E PDF',
    code: `E2E-PDF-${Date.now().toString(36).toUpperCase()}`,
  });
});

test.afterAll(async () => {
  await api(page, 'DELETE', `/projects/${project.id}`);
  await page.context().close();
});

test('çok sayfalı PDF açılır ve çizilir', async () => {
  await page.goto(`/projects/${project.id}`);
  await expect(page.getByRole('button', { name: 'Upload files' })).toBeVisible();
  await page.getByTestId('file-input').setInputFiles(PDF3);
  await page.getByRole('link', { name: 'View cok-sayfali-3.pdf' }).click();
  await expect(page.getByTestId('pdf-page')).toHaveText('Page 1 of 3', { timeout: 30_000 });
  await expect.poll(() => inkRatio(page), { timeout: 15_000 }).toBeGreaterThan(0.001);
});

test('sayfa geçişi, zoom, sığdır ve döndür', async () => {
  await page.getByRole('button', { name: 'Next page', exact: true }).click();
  await expect(page.getByTestId('pdf-page')).toHaveText('Page 2 of 3');

  const zoom = page.getByTestId('pdf-zoom');
  const fitText = await zoom.textContent();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(zoom).not.toHaveText(fitText ?? '');
  await page.getByRole('button', { name: 'Fit to view' }).click();
  await expect(zoom).toHaveText(fitText ?? '');

  // Tekerlekle zoom
  const box = await page.getByTestId('pdf-canvas').boundingBox();
  if (!box) throw new Error('canvas yok');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -400);
  await expect(zoom).not.toHaveText(fitText ?? '');

  // Döndürme: yatay pafta dikey olunca sığdırma ölçeği değişir
  await page.getByRole('button', { name: 'Rotate' }).click();
  await expect(zoom).not.toHaveText(fitText ?? '');
  await expect.poll(() => inkRatio(page)).toBeGreaterThan(0.001);
});

test('tüm sayfalarda metin arar ve eşleşmeler arasında gezinir', async () => {
  await page.getByLabel('Find in document').fill('s302');
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  const m = page.getByTestId('pdf-matches');
  await expect(m).toHaveText(/^1 of \d+$/);
  const total = Number((await m.textContent())?.split(' of ')[1]);
  expect(total).toBeGreaterThanOrEqual(3); // her sayfada en az bir
  // Eşleşme ekranın ortasına getirilir ve vurgulanır (döndürülmüş metinde de)
  await expect.poll(() => highlightRatio(page)).toBeGreaterThan(0.0003);
  await page.getByRole('button', { name: 'Next match' }).click();
  await expect(m).toHaveText(`2 of ${total}`);
  await expect.poll(() => highlightRatio(page)).toBeGreaterThan(0.0003);
  await page.screenshot({ path: test.info().outputPath('pdf.png') });

  await page.getByLabel('Find in document').fill('böyle bir metin yok');
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  await expect(m).toHaveText('No matches');
});
