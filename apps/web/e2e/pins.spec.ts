import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// PDF pinleri (dilim 2.4a): paftada Issue, pin, Issue'dan paftaya, yeni sürüme taşıma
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

/** PDF'i görüntüleyicide açar ve ilk çizimi bekler */
async function openViewer(page: Page) {
  await page.goto(`/projects/${project.id}`);
  await page.getByRole('link', { name: `View ${NAME}` }).click();
  await expect(page.getByTestId('pdf-page')).toContainText('Sayfa 1 / 3');
}

test.beforeAll(async ({ browser }) => {
  await (await session(browser, 'editor')).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: 'E2E Pinler',
    code: `E2E-PN-${Date.now().toString(36).toUpperCase()}`,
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

test('paftada noktaya tıklanarak Issue açılır; pin o noktada görünür', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await page.getByTestId('file-input').setInputFiles(PDF);
  await expect(page.getByTestId(`upload-${NAME}`)).toHaveAttribute('data-status', 'done');
  await openViewer(page);

  await page.getByRole('button', { name: 'Issue ekle' }).click();
  const canvas = page.getByTestId('pdf-canvas');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('canvas yok');
  const at = { x: box.x + box.width / 2 - 40, y: box.y + box.height / 2 + 30 };
  await page.mouse.click(at.x, at.y);

  const dialog = page.getByRole('dialog', { name: 'Create issue' });
  await expect(dialog).toContainText('page 1');
  await dialog.getByLabel('Title').fill('Kapı ölçüsü tutmuyor');
  await page.getByRole('combobox', { name: 'Issue type' }).click();
  await page.getByRole('option', { name: 'Tasarım hatası', exact: true }).click();
  await dialog.getByRole('button', { name: 'Create' }).click();

  const drawer = page.getByRole('dialog', { name: '#1 Kapı ölçüsü tutmuyor' });
  await expect(drawer.getByTestId('issue-placement')).toContainText(
    `Placement: ${NAME} · v1 · page 1`,
  );
  await page.keyboard.press('Escape');

  // Pinin ucu tıklanan noktada (iğne: alt-orta)
  const pin = page.getByRole('button', { name: 'Issue #1: Kapı ölçüsü tutmuyor' });
  const pb = await pin.boundingBox();
  if (!pb) throw new Error('pin yok');
  expect(Math.abs(pb.x + pb.width / 2 - at.x)).toBeLessThan(3);
  expect(Math.abs(pb.y + pb.height - at.y)).toBeLessThan(3);

  // Başka sayfada görünmez; geri dönünce görünür; döndürünce de kaybolmaz
  await page.getByRole('button', { name: 'Sonraki', exact: true }).click();
  await expect(pin).toHaveCount(0);
  await page.getByRole('button', { name: 'Önceki', exact: true }).click();
  await expect(pin).toBeVisible();
  await page.getByRole('button', { name: 'Döndür' }).click();
  await expect(pin).toBeVisible();

  // Pine tıklayınca ayrıntı açılır
  await pin.click();
  await expect(page.getByRole('dialog', { name: '#1 Kapı ölçüsü tutmuyor' })).toBeVisible();
  await page.context().close();
});

test("Issues sekmesinden 'Show on sheet' görüntüleyiciyi açar", async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}/issues`);
  await page.getByTestId('issue-1').click();
  await page.getByRole('link', { name: 'Show on sheet' }).click();
  await expect(page.getByTestId('pdf-page')).toContainText('Sayfa 1 / 3');
  await expect(page.getByRole('dialog', { name: '#1 Kapı ölçüsü tutmuyor' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Issue #1: Kapı ölçüsü tutmuyor' })).toBeVisible();
  await page.context().close();
});

test('yeni sürümde pin soluk görünür; "Move to this version" ile güncel sürüme alınır', async ({
  browser,
}) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await page.getByTestId('file-input').setInputFiles(PDF);
  await expect(page.getByTestId(`upload-${NAME}`).last()).toHaveAttribute('data-status', 'done');
  await expect(page.getByTestId(`doc-${NAME}`)).toContainText('v2');
  await openViewer(page);

  const pin = page.getByRole('button', { name: 'Issue #1: Kapı ölçüsü tutmuyor' });
  await expect(pin).toHaveCSS('opacity', '0.45');
  await page.getByRole('button', { name: 'Issues (1)' }).click();
  await expect(page.getByTestId('file-issue-1')).toContainText('v1 sürümünde konuldu');
  await page.getByTestId('file-issue-1').click();
  const drawer = page.getByRole('dialog', { name: '#1 Kapı ölçüsü tutmuyor' });
  await drawer.getByRole('button', { name: 'Move to this version' }).click();
  await expect(drawer.getByTestId('issue-placement')).toContainText('v2');
  await expect(pin).toHaveCSS('opacity', '1');
  await page.context().close();
});
