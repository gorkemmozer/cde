import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// Damgalar (dilim 2.10e, ADR 0024)
test.describe.configure({ mode: 'serial' });

const PDF = fileURLToPath(new URL('../../../samples/revizyon-A.pdf', import.meta.url));
const NAME = 'revizyon-A.pdf';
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
  await expect(page.getByTestId('pdf-page')).toContainText('Sayfa 1 /');
}

const stamps = (page: Page) => page.locator('[data-testid="markup-layer"] [data-stamp]');

test.beforeAll(async ({ browser }) => {
  for (const u of ['editor', 'viewer']) await (await session(browser, u)).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: 'E2E Damga',
    code: `E2E-ST-${Date.now().toString(36).toUpperCase()}`,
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

test('editor şablon oluşturur, doldurur ve damgayı paftaya yerleştirir', async ({ browser }) => {
  test.slow();
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await page.getByTestId('file-input').setInputFiles(PDF);
  await expect(page.getByTestId(`upload-${NAME}`)).toHaveAttribute('data-status', 'done');
  await openViewer(page);

  await page.getByRole('button', { name: 'İşaretle', exact: true }).click();
  await page
    .getByRole('toolbar', { name: 'İşaretleme araçları' })
    .getByRole('button', { name: 'Damga' })
    .click();
  let modal = page.getByRole('dialog', { name: 'Damgalar' });
  await expect(modal).toContainText('Projede damga şablonu yok.');
  await modal.getByRole('button', { name: 'Şablon oluştur' }).click();

  modal = page.getByRole('dialog', { name: 'Damga şablonu oluştur' });
  await modal.getByLabel('Şablon adı').fill('Uygulama onayı');
  await modal.getByLabel('Damga başlığı').fill('Uygulama Onayı');
  await modal.getByLabel('Onaylayan ve tarih').check();
  await modal.getByRole('button', { name: 'Damga rengi: Mavi' }).click();
  await expect(modal.getByTestId('stamp-preview')).toContainText('Uygulama Onayı');
  await modal.getByRole('button', { name: 'Kaydet' }).click();

  modal = page.getByRole('dialog', { name: 'Damgalar' });
  await modal.getByRole('radio', { name: 'Uygulama onayı' }).check();
  await modal.getByRole('button', { name: 'İleri' }).click();
  modal = page.getByRole('dialog', { name: 'Damga: Uygulama onayı' });
  await modal.getByRole('combobox', { name: 'Onay durumu' }).click();
  await page.getByRole('option', { name: 'Yorumlarla onaylandı', exact: true }).click();
  await modal.getByLabel('Yorumlar').fill('Kapı ölçüsü kontrol edilecek');
  await expect(modal.getByTestId('stamp-preview')).toContainText(
    'Yorum: Kapı ölçüsü kontrol edilecek',
  );
  await modal.getByRole('button', { name: 'Yerleştir' }).click();

  const cancel = page.getByRole('button', { name: /İptal – damgayı yerleştirmek/ });
  await expect(cancel).toBeVisible();
  const box = await page.getByTestId('pdf-canvas').boundingBox();
  if (!box) throw new Error('canvas yok');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(cancel).toBeHidden();

  await expect(stamps(page)).toHaveCount(1);
  const stamp = stamps(page).first();
  await expect(stamp).toContainText('Uygulama Onayı');
  await expect(stamp).toContainText('Yorumlarla onaylandı');
  await expect(stamp).toContainText('Mehmet Düzenleyici ·');
  // Sol üst köşe tıklanan noktada
  const at = await stamp.boundingBox();
  if (!at) throw new Error('damga yok');
  expect(Math.abs(at.x - (box.x + box.width / 2))).toBeLessThan(4);
  expect(Math.abs(at.y - (box.y + box.height / 2))).toBeLessThan(4);
  await page.context().close();
});

test('damga yayımlanmış görünür; Görüntüle seviyesi yerleştiremez', async ({ browser }) => {
  const page = await session(browser, 'viewer');
  await openViewer(page);
  await expect(stamps(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'İşaretle', exact: true }).click();
  await expect(
    page
      .getByRole('toolbar', { name: 'İşaretleme araçları' })
      .getByRole('button', { name: 'Damga' }),
  ).toHaveCount(0);
  await page.context().close();
});
