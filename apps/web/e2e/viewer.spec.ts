import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

test.describe.configure({ mode: 'serial' });
test.setTimeout(120_000);

const IFC = fileURLToPath(new URL('../../../samples/BULGARYBAR_2026-07-10.ifc', import.meta.url));
let project: { id: string; rootFolderId: string };
let page: Page;

/** Tuval üzerinde bir elemana isabet eden ekran noktası bulur (testte hedef seçmek için). */
/** Üretim derlemesinde (E2E_EXTERNAL) `window.__cdeViewer` kancası yoktur; ona dayanan testler atlanır */
const needsDevHook = () =>
  test.skip(!!process.env.E2E_EXTERNAL, 'görüntüleyici kancası yalnızca geliştirme derlemesinde');

async function findHitPixel(p: Page, region: { x0: number; x1: number }) {
  return p.evaluate(async ({ x0, x1 }) => {
    const v = (
      window as unknown as { __cdeViewer?: { pickAt(x: number, y: number): Promise<unknown> } }
    ).__cdeViewer;
    const el = document.querySelector('[data-testid="viewer-canvas"]');
    if (!v || !el) throw new Error('görüntüleyici yok');
    const r = el.getBoundingClientRect();
    for (let fy = 0.3; fy <= 0.8; fy += 0.05) {
      for (let fx = x0; fx <= x1; fx += 0.02) {
        const x = r.left + r.width * fx;
        const y = r.top + r.height * fy;
        if (await v.pickAt(x, y)) return { x, y };
      }
    }
    return null;
  }, region);
}

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext({ viewport: { width: 1400, height: 800 } })).newPage();
  await login(page, 'admin');
  await expect(page.getByTestId('current-user')).toBeVisible();
  project = await api(page, 'POST', '/projects', {
    name: 'E2E Görüntüleyici',
    code: `E2E-3D-${Date.now().toString(36).toUpperCase()}`,
  });
});

test.afterAll(async () => {
  await api(page, 'DELETE', `/projects/${project.id}`);
  await page.context().close();
});

test('IFC yüklenir, dönüştürülür ve görüntüleyicide açılır', async () => {
  await page.goto(`/projects/${project.id}`);
  await expect(page.getByRole('button', { name: 'Upload files' })).toBeVisible();
  await page.getByTestId('file-input').setInputFiles(IFC);
  const open = page.getByRole('link', { name: 'View BULGARYBAR_2026-07-10.ifc' });
  await expect(open).toBeVisible({ timeout: 60_000 });
  await open.click();

  await expect(page.getByTestId('viewer-status')).toHaveText('Model loaded', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Categories' }).click();
  const cats = page.getByTestId('categories');
  await expect(cats).toContainText('IFCBEAM (49)');
  await expect(cats).toContainText('IFCCOLUMN (15)');
});

test('kategori gizlenir ve tekrar gösterilir', async () => {
  const beam = page.getByRole('checkbox', { name: 'IFCBEAM (49)' });
  await beam.uncheck();
  await expect(beam).not.toBeChecked();
  await beam.check();
  await expect(beam).toBeChecked();
  // Kart tuvalin bir kısmını örter: sonraki testler tuvale tıklar
  await page.getByRole('button', { name: 'Close Categories' }).click();
});

test('tıklanan elemanın özellikleri gösterilir', async () => {
  needsDevHook();
  const hit = await findHitPixel(page, { x0: 0.2, x1: 0.8 });
  if (!hit) throw new Error('modelde isabet eden nokta bulunamadı');
  await page.mouse.click(hit.x, hit.y);
  const props = page.getByTestId('properties');
  await expect(props).toContainText(/IFC(BEAM|COLUMN|MEMBER)/);
  await expect(props).toContainText('Tekla Common');
});

test('mesafe ölçüsü alınır', async () => {
  needsDevHook();
  await page.getByRole('button', { name: 'Measure distance' }).click();
  const a = await findHitPixel(page, { x0: 0.15, x1: 0.45 });
  const b = await findHitPixel(page, { x0: 0.55, x1: 0.85 });
  if (!a || !b) throw new Error('ölçü için iki nokta bulunamadı');
  for (const p of [a, b]) {
    await page.mouse.move(p.x - 4, p.y - 4);
    await page.mouse.move(p.x, p.y, { steps: 4 });
    await page.waitForTimeout(300);
    await page.mouse.dblclick(p.x, p.y);
    await page.waitForTimeout(300);
  }
  await expect(page.getByTestId('measurements')).toContainText(/\d m/);
  await page.screenshot({ path: test.info().outputPath('viewer.png') });
});
