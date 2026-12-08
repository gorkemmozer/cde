import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// Model pinleri (dilim 2.4b): 3B'de Issue, pin, kayıtlı görünüm, yeni sürüme taşıma
test.describe.configure({ mode: 'serial' });
test.setTimeout(150_000);
// Tuvalde isabet noktası ve kamera `window.__cdeViewer` kancasıyla okunur (yalnızca geliştirme)
test.skip(!!process.env.E2E_EXTERNAL, 'görüntüleyici kancası yalnızca geliştirme derlemesinde');

const IFC = fileURLToPath(new URL('../../../samples/BULGARYBAR_2026-07-10.ifc', import.meta.url));
const NAME = 'BULGARYBAR_2026-07-10.ifc';
const PIN = 'Issue #1: Kolon bağlantısı eksik';
let project: { id: string };

type Vec = { x: number; y: number; z: number };
type Cam = { position: Vec; target: Vec };
type Hook = {
  pickAt(x: number, y: number): Promise<unknown>;
  getCamera(): Cam;
  setCamera(c: Cam): Promise<void>;
};

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (
    await browser.newContext({ viewport: { width: 1400, height: 800 } })
  ).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

async function openViewer(page: Page) {
  await page.goto(`/projects/${project.id}`);
  const open = page.getByRole('link', { name: `View ${NAME}` });
  await expect(open).toBeVisible({ timeout: 60_000 });
  await open.click();
  await expect(page.getByTestId('viewer-status')).toHaveText('Model yüklendi', { timeout: 90_000 });
}

async function hitPixel(page: Page) {
  return page.evaluate(async () => {
    const v = (window as unknown as { __cdeViewer?: Hook }).__cdeViewer;
    const el = document.querySelector('[data-testid="viewer-canvas"]');
    if (!v || !el) throw new Error('görüntüleyici yok');
    const r = el.getBoundingClientRect();
    for (let fy = 0.4; fy <= 0.8; fy += 0.05)
      for (let fx = 0.3; fx <= 0.7; fx += 0.02) {
        const x = r.left + r.width * fx;
        const y = r.top + r.height * fy;
        if (await v.pickAt(x, y)) return { x, y };
      }
    return null;
  });
}

const camera = (page: Page) =>
  page.evaluate(() => (window as unknown as { __cdeViewer: Hook }).__cdeViewer.getCamera());

const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

let saved: Cam;

test.beforeAll(async ({ browser }) => {
  await (await session(browser, 'editor')).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: 'E2E Model Pinleri',
    code: `E2E-MP-${Date.now().toString(36).toUpperCase()}`,
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'editor@cde.local',
    rootLevel: 'upload',
  });
  await api(admin, 'PUT', `/projects/${project.id}/tools/issues/permissions`, {
    principalType: 'all',
    principalId: 'all',
    level: 'manage',
  });
  await admin.context().close();
});

test.afterAll(async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});

test('modelde noktaya tıklanarak Issue açılır; pin o noktada, görünüm kaydedilir', async ({
  browser,
}) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await page.getByTestId('file-input').setInputFiles(IFC);
  await expect(page.getByTestId(`upload-${NAME}`)).toHaveAttribute('data-status', 'done', {
    timeout: 60_000,
  });
  await openViewer(page);

  const at = await hitPixel(page);
  if (!at) throw new Error('modelde isabet eden nokta bulunamadı');
  saved = await camera(page);
  await page.getByRole('button', { name: 'Issue ekle' }).click();
  await page.mouse.click(at.x, at.y);

  const dialog = page.getByRole('dialog', { name: 'Create issue' });
  await expect(dialog).toContainText('chosen point in the model');
  await dialog.getByLabel('Title').fill('Kolon bağlantısı eksik');
  await page.getByRole('combobox', { name: 'Issue type' }).click();
  await page.getByRole('option', { name: 'Tasarım hatası', exact: true }).click();
  await dialog.getByRole('button', { name: 'Create' }).click();

  const drawer = page.getByRole('dialog', { name: '#1 Kolon bağlantısı eksik' });
  await expect(drawer.getByTestId('issue-placement')).toContainText(
    `Placement: ${NAME} · v1 · model`,
  );
  await page.keyboard.press('Escape');

  // Pinin ucu tıklanan noktada (iğne: alt-orta, dünya noktasına bağlı)
  const pin = page.getByRole('button', { name: PIN });
  await expect(pin).toBeVisible();
  const pb = await pin.boundingBox();
  if (!pb) throw new Error('pin yok');
  expect(Math.abs(pb.x + pb.width / 2 - at.x)).toBeLessThan(3);
  expect(Math.abs(pb.y + pb.height - at.y)).toBeLessThan(3);

  // Kamera değişince pin ekranda yer değiştirir; "Go to pin" kayıtlı görünüme döner
  await page.evaluate(async (c) => {
    const v = (window as unknown as { __cdeViewer: Hook }).__cdeViewer;
    await v.setCamera({
      position: { x: c.position.x * 1.6, y: c.position.y * 1.6, z: c.position.z * 1.6 },
      target: c.target,
    });
  }, saved);
  expect(dist((await camera(page)).position, saved.position)).toBeGreaterThan(1);
  await page.getByRole('button', { name: 'Issues (1)' }).click();
  await page.getByTestId('file-issue-1').click();
  await drawer.getByRole('button', { name: 'Go to pin' }).click();
  await expect
    .poll(async () => dist((await camera(page)).position, saved.position))
    .toBeLessThan(0.01);

  // Pine tıklayınca ayrıntı açılır
  await page.keyboard.press('Escape');
  await pin.click();
  await expect(drawer).toBeVisible();
  await page.context().close();
});

test("Issues sekmesinden 'Show in model' kayıtlı görünümle açar", async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}/issues`);
  await page.getByTestId('issue-1').click();
  await page.getByRole('link', { name: 'Show in model' }).click();
  await expect(page.getByTestId('viewer-status')).toHaveText('Model yüklendi', { timeout: 90_000 });
  await expect(page.getByRole('dialog', { name: '#1 Kolon bağlantısı eksik' })).toBeVisible();
  await expect(page.getByRole('button', { name: PIN })).toBeVisible();
  await expect
    .poll(async () => dist((await camera(page)).position, saved.position))
    .toBeLessThan(0.01);
  await page.context().close();
});

test('yeni sürümde pin soluk görünür; "Move to this version" ile güncel sürüme alınır', async ({
  browser,
}) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await page.getByTestId('file-input').setInputFiles(IFC);
  await expect(page.getByTestId(`upload-${NAME}`).last()).toHaveAttribute('data-status', 'done', {
    timeout: 60_000,
  });
  await expect(page.getByTestId(`doc-${NAME}`)).toContainText('v2');
  await openViewer(page);

  const pin = page.getByRole('button', { name: PIN });
  await expect(pin).toHaveCSS('opacity', '0.45');
  await page.getByRole('button', { name: 'Issues (1)' }).click();
  await expect(page.getByTestId('file-issue-1')).toContainText('v1 sürümünde konuldu');
  await page.getByTestId('file-issue-1').click();
  const drawer = page.getByRole('dialog', { name: '#1 Kolon bağlantısı eksik' });
  await drawer.getByRole('button', { name: 'Move to this version' }).click();
  await expect(drawer.getByTestId('issue-placement')).toContainText('v2');
  await expect(pin).toHaveCSS('opacity', '1');
  await page.context().close();
});
