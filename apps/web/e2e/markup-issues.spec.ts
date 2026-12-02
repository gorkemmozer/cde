import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// İşaretleme listesi, süzgeç ve işaretlemeden Issue (dilim 2.5b)
test.describe.configure({ mode: 'serial' });

const PDF = fileURLToPath(new URL('../../../samples/cok-sayfali-3.pdf', import.meta.url));
const NAME = 'cok-sayfali-3.pdf';
const ISSUE = 'Bulut içindeki kapı açılmıyor';
let project: { id: string };

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

async function openViewer(page: Page) {
  await page.goto(`/projects/${project.id}`);
  await page.getByRole('link', { name: `${NAME} görüntüle` }).click();
  await expect(page.getByTestId('pdf-page')).toContainText('Sayfa 1 / 3');
}

const markups = (page: Page) => page.locator('[data-testid="markup-layer"] [data-markup]');
const shapeBox = async (page: Page) =>
  markups(page).first().locator(':scope > :first-child').boundingBox();

test.beforeAll(async ({ browser }) => {
  for (const u of ['editor', 'viewer']) await (await session(browser, u)).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: 'E2E İşaretleme Issue',
    code: `E2E-MI-${Date.now().toString(36).toUpperCase()}`,
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'editor@cde.local',
    rootLevel: 'upload',
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'viewer@cde.local',
    rootLevel: 'view',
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

test('bulut çizilir ve ondan Issue açılır; işaretleme bağlanır ve yayımlanır', async ({
  browser,
}) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await page.getByTestId('file-input').setInputFiles(PDF);
  await expect(page.getByTestId(`upload-${NAME}`)).toHaveAttribute('data-status', 'done');
  await openViewer(page);

  await page.getByRole('button', { name: 'İşaretle', exact: true }).click();
  await page.getByRole('button', { name: 'Bulut' }).click();
  const box = await page.getByTestId('pdf-canvas').boundingBox();
  if (!box) throw new Error('canvas yok');
  const a = { x: box.x + box.width / 2 - 100, y: box.y + box.height / 2 - 50 };
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 200, a.y + 100, { steps: 5 });
  await page.mouse.up();
  await expect(markups(page)).toHaveCount(1);

  await page.getByRole('button', { name: 'Seç' }).click();
  const sb = await shapeBox(page);
  if (!sb) throw new Error('işaretleme yok');
  await page.mouse.click(sb.x + 2, sb.y + sb.height / 2);
  const panel = page.getByTestId('markup-panel');
  await expect(panel).toContainText('Yalnızca siz görüyorsunuz');
  await panel.getByRole('button', { name: 'Issue oluştur' }).click();

  const dialog = page.getByRole('dialog', { name: 'Yeni Issue' });
  await expect(dialog).toContainText("Seçili işaretleme Issue'ya bağlanır");
  await dialog.getByLabel('Başlık').fill(ISSUE);
  await page.getByRole('combobox', { name: 'Issue tipi' }).click();
  await page.getByRole('option', { name: 'Tasarım hatası', exact: true }).click();
  await dialog.getByRole('button', { name: 'Oluştur' }).click();

  const drawer = page.getByRole('dialog', { name: `#1 ${ISSUE}` });
  await expect(drawer.getByTestId('issue-markup')).toContainText('Bağlı işaretleme: Bulut · s.1');
  await page.keyboard.press('Escape');
  // Pin bulutun üst kenarının ortasında (markupAnchor)
  const pin = page.getByTestId('pdf-canvas').getByRole('button', { name: `Issue #1: ${ISSUE}` });
  const pb = await pin.boundingBox();
  if (!pb) throw new Error('pin yok');
  expect(Math.abs(pb.x + pb.width / 2 - (sb.x + sb.width / 2))).toBeLessThan(4);
  // Bulutun yayları kutunun dışına ~yay boyu (≥ 8 px) taşar; uç kutunun üst kenarında, yayın içinde
  const tip = pb.y + pb.height;
  expect(tip).toBeGreaterThan(sb.y);
  expect(tip - sb.y).toBeLessThan(14);

  await page.mouse.click(sb.x + 2, sb.y + sb.height / 2);
  await expect(panel).toContainText('Yayımlandı');
  await expect(panel.getByRole('button', { name: `Issue #1: ${ISSUE}` })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Issue oluştur' })).toHaveCount(0);
  await page.context().close();
});

test('listede süzülür ve gizlenir; Issue çekmecesinden işaretlemeye gidilir', async ({
  browser,
}) => {
  const page = await session(browser, 'viewer');
  await openViewer(page);
  await expect(markups(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'İşaretlemeler (1)' }).click();
  const list = page.getByLabel('İşaretlemeler', { exact: true });
  await expect(list.getByTestId('markup-row')).toHaveCount(1);
  await expect(list.getByTestId('markup-row')).toContainText('#1');

  await page.getByRole('combobox', { name: 'Tür' }).click();
  await page.getByRole('option', { name: 'Dikdörtgen', exact: true }).click();
  await expect(list.getByTestId('markup-row')).toHaveCount(0);
  await expect(markups(page)).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Tür' }).click();
  await page.getByRole('option', { name: 'Bulut', exact: true }).click();
  await expect(markups(page)).toHaveCount(1);
  await page.getByLabel('Paftada gizle').check();
  await expect(markups(page)).toHaveCount(0);
  await page.getByLabel('Paftada gizle').uncheck();
  await expect(markups(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'İşaretlemeler (1)' }).click();

  await page.goto(`/projects/${project.id}/issues`);
  await page.getByTestId('issue-1').click();
  await page.getByRole('link', { name: 'Paftada göster' }).click();
  const drawer = page.getByRole('dialog', { name: `#1 ${ISSUE}` });
  await drawer.getByTestId('issue-markup').getByRole('button', { name: 'Göster' }).click();
  await expect(page.getByTestId('markup-panel')).toContainText('Bulut');
  await expect(page.getByTestId('markup-selection')).toBeAttached();
  await page.context().close();
});
