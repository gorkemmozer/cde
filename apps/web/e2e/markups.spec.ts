import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// 2B işaretleme (dilim 2.5a): çiz, taşı, yayımla, metin, yeni sürüme aktarma, sil
test.describe.configure({ mode: 'serial' });

const PDF = fileURLToPath(new URL('../../../samples/cok-sayfali-3.pdf', import.meta.url));
const NAME = 'cok-sayfali-3.pdf';
let project: { id: string };

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

async function openViewer(page: Page) {
  await page.goto(`/projects/${project.id}`);
  await page.getByRole('link', { name: `View ${NAME}` }).click();
  await expect(page.getByTestId('pdf-page')).toContainText('Page 1 of 3');
}

async function canvasBox(page: Page) {
  const box = await page.getByTestId('pdf-canvas').boundingBox();
  if (!box) throw new Error('canvas yok');
  return box;
}

const markups = (page: Page) => page.locator('[data-testid="markup-layer"] [data-markup]');
/** Görünen şeklin kutusu (grubun kutusu görünmez geniş isabet alanını da içerir) */
const shapeBox = async (page: Page) =>
  markups(page).first().locator(':scope > :first-child').boundingBox();

test.beforeAll(async ({ browser }) => {
  for (const u of ['editor', 'viewer']) await (await session(browser, u)).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: 'E2E İşaretleme',
    code: `E2E-MK-${Date.now().toString(36).toUpperCase()}`,
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'editor@cde.local',
    rootLevel: 'upload',
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'viewer@cde.local',
    rootLevel: 'view',
  });
  await admin.context().close();
});

test.afterAll(async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});

test('dikdörtgen çizilir, kalıcıdır, taşınır; taslak başkasına görünmez', async ({ browser }) => {
  // Dört kez görüntüleyici açar, iki oturum kurar: CI'da ~24 sn, yavaş çalıştırıcıda 30 sn'yi aşar
  test.slow();
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await page.getByTestId('file-input').setInputFiles(PDF);
  await expect(page.getByTestId(`upload-${NAME}`)).toHaveAttribute('data-status', 'done');
  await openViewer(page);

  await page.getByRole('button', { name: 'Markup tools', exact: true }).click();
  const tools = page.getByRole('toolbar', { name: 'İşaretleme araçları' });
  await tools.getByRole('button', { name: 'Renk: Mavi' }).click();
  await tools.getByRole('button', { name: 'Dikdörtgen' }).click();
  const box = await canvasBox(page);
  const a = { x: box.x + box.width / 2 - 80, y: box.y + box.height / 2 - 40 };
  const b = { x: a.x + 160, y: a.y + 80 };
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();

  await expect(markups(page)).toHaveCount(1);
  const rect = markups(page).first();
  await expect(rect).toHaveAttribute('aria-label', /^Dikdörtgen – /);
  await expect(rect).toHaveAttribute('stroke', '#1971c2');

  // Kalıcı: yeniden açınca aynı yerde
  await openViewer(page);
  await expect(markups(page)).toHaveCount(1);
  const before = await shapeBox(page);
  if (!before) throw new Error('işaretleme yok');
  expect(Math.abs(before.x - a.x)).toBeLessThan(4);

  // Seç kipinde kenarına tıklanınca seçilir; sürükleyince taşınır
  await page.getByRole('button', { name: 'Markup tools', exact: true }).click();
  const edge = { x: before.x + 1, y: before.y + before.height / 2 };
  await page.mouse.click(edge.x, edge.y);
  const panel = page.getByTestId('markup-panel');
  await expect(panel).toContainText('Yalnızca siz görüyorsunuz');
  await page.mouse.move(edge.x, edge.y);
  await page.mouse.down();
  await page.mouse.move(edge.x + 60, edge.y + 30, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await shapeBox(page))?.x ?? 0).toBeGreaterThan(before.x + 50);
  await openViewer(page);
  await expect.poll(async () => (await shapeBox(page))?.x ?? 0).toBeGreaterThan(before.x + 50);
  await page.context().close();

  const viewer = await session(browser, 'viewer');
  await openViewer(viewer);
  await expect(viewer.getByTestId('markup-layer')).toBeAttached();
  await expect(markups(viewer)).toHaveCount(0);
  await viewer.context().close();
});

test('yayımlanan işaretlemeyi herkes görür; view seviyesi metin ekler ama yayımlayamaz', async ({
  browser,
}) => {
  const page = await session(browser, 'editor');
  await openViewer(page);
  const rb = await shapeBox(page);
  if (!rb) throw new Error('işaretleme yok');
  await page.mouse.click(rb.x + 1, rb.y + rb.height / 2);
  await page.getByTestId('markup-panel').getByRole('button', { name: 'Yayımla' }).click();
  await expect(page.getByTestId('markup-panel')).toContainText('Yayımlandı');
  await page.context().close();

  const viewer = await session(browser, 'viewer');
  await openViewer(viewer);
  await expect(markups(viewer)).toHaveCount(1);
  const vb = await shapeBox(viewer);
  if (!vb) throw new Error('işaretleme yok');
  await viewer.mouse.click(vb.x + 1, vb.y + vb.height / 2);
  const panel = viewer.getByTestId('markup-panel');
  await expect(panel).toContainText('Yayımlandı');
  await expect(panel.getByRole('button')).toHaveCount(0);

  await viewer.getByRole('button', { name: 'Markup tools', exact: true }).click();
  await viewer.getByRole('button', { name: 'Metin' }).click();
  const box = await canvasBox(viewer);
  await viewer.mouse.click(box.x + box.width / 2 - 100, box.y + box.height / 2 + 120);
  const input = viewer.getByRole('textbox', { name: 'İşaretleme metni' });
  await input.fill('Kot farkını kontrol edin');
  await input.press('Enter');
  await expect(markups(viewer)).toHaveCount(2);
  await expect(viewer.getByTestId('markup-layer')).toContainText('Kot farkını kontrol edin');
  await viewer.getByRole('button', { name: 'Seç' }).click();
  // Metin isabet alanının altında (pointer-events: none); kutunun ortasına tıklanır
  const tb = await viewer
    .getByTestId('markup-layer')
    .getByText('Kot farkını kontrol edin')
    .boundingBox();
  if (!tb) throw new Error('metin yok');
  await viewer.mouse.click(tb.x + tb.width / 2, tb.y + tb.height / 2);
  await expect(viewer.getByTestId('markup-panel')).toContainText('Yalnızca siz görüyorsunuz');
  await expect(
    viewer.getByTestId('markup-panel').getByRole('button', { name: 'Yayımla' }),
  ).toHaveCount(0);
  await viewer.context().close();
});

test('yeni sürüm yüklenince işaretlemeler aktarılır; Delete ile silinir', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await page.getByTestId('file-input').setInputFiles(PDF);
  await expect(page.getByTestId(`upload-${NAME}`).last()).toHaveAttribute('data-status', 'done');
  await expect(page.getByTestId(`doc-${NAME}`)).toContainText('v2');
  await openViewer(page);
  // Editor yayımlanmış dikdörtgeni görür; viewer'ın taslak metni aktarılsa da ona görünmez
  await expect(markups(page)).toHaveCount(1);
  const rb = await shapeBox(page);
  if (!rb) throw new Error('işaretleme yok');
  await page.mouse.click(rb.x + 1, rb.y + rb.height / 2);
  await expect(page.getByTestId('markup-panel')).toContainText('Yayımlandı');
  await page.keyboard.press('Delete');
  await expect(markups(page)).toHaveCount(0);
  await openViewer(page);
  await expect(page.getByTestId('pdf-page')).toContainText('Page 1 of 3');
  await expect(markups(page)).toHaveCount(0);
  await page.context().close();

  const viewer = await session(browser, 'viewer');
  await openViewer(viewer);
  await expect(viewer.getByTestId('markup-layer')).toContainText('Kot farkını kontrol edin');
  await viewer.context().close();
});
