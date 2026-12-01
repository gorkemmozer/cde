import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// Klasör yetkileri paneli ve yetki raporu (ADR 0010, dilim 1.7b)
test.describe.configure({ mode: 'serial' });

let project: { id: string; code: string; rootFolderId: string };

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

test('hazırlık: viewer yetkisiz üye olarak eklenir, Statik klasörü açılır', async ({ browser }) => {
  await (await session(browser, 'viewer')).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: 'E2E Yetki',
    code: `E2E-FP-${Date.now().toString(36).toUpperCase()}`,
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, { email: 'viewer@cde.local' });
  await api(admin, 'POST', '/folders', { parentId: project.rootFolderId, name: 'Statik' });
  await admin.context().close();

  const viewer = await session(browser, 'viewer');
  await viewer.goto(`/projects/${project.id}`);
  await expect(viewer.getByText('size henüz klasör yetkisi verilmedi')).toBeVisible();
  await viewer.context().close();
});

test('yönetici Statik klasöründe viewer\'a "Görüntüle + İndir" verir', async ({ browser }) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}`);
  await page.getByRole('link', { name: /Statik/ }).click();
  await page.getByRole('button', { name: 'Yetkiler' }).click();
  const drawer = page.getByRole('dialog', { name: 'Yetkiler: Statik' });
  await expect(drawer.getByText('yönetici dışında kimsenin yetkisi yok')).toBeVisible();

  await drawer.getByRole('combobox', { name: 'Yetki hedefi' }).click();
  await page.getByRole('option', { name: 'Zeynep Görüntüleyici' }).click();
  await drawer.getByRole('combobox', { name: 'Verilecek yetki' }).click();
  await page.getByRole('option', { name: 'Görüntüle + İndir' }).click();
  await drawer.getByRole('button', { name: 'Yetki ver' }).click();

  const row = drawer.getByTestId('permission-Zeynep Görüntüleyici');
  await expect(row).toContainText('Bu klasör');
  await expect(drawer.getByRole('combobox', { name: 'Zeynep Görüntüleyici yetkisi' })).toHaveValue(
    'Görüntüle + İndir',
  );
  await page.context().close();
});

test("viewer yalnızca Statik'i görür; kökün içeriğini görmez", async ({ browser }) => {
  const page = await session(browser, 'viewer');
  await page.goto(`/projects/${project.id}`);
  await expect(page.getByText('içeriğini görme yetkiniz yok')).toBeVisible();
  await page.getByRole('link', { name: /Statik/ }).click();
  await expect(page.getByText('Bu klasör boş.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Yeni klasör' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Yetkiler' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Yetki raporu' })).toHaveCount(0);
  await page.context().close();
});

test('yetki raporu etkin seviyeleri gösterir ve CSV indirilir', async ({ browser }) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}`);
  await page.getByRole('tab', { name: 'Yetki raporu' }).click();
  const statik = page.getByTestId('report-Statik');
  await expect(statik).toContainText('İndir');
  await expect(statik).toContainText('Yönet');
  await expect(page.getByTestId('report-Proje Dosyaları')).toContainText('—');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'CSV indir' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`${project.code}-yetki-raporu.csv`);
  await page.context().close();
});

test('yetki kaldırılınca viewer yeniden hiçbir klasörü görmez', async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await admin.goto(`/projects/${project.id}`);
  await admin.getByRole('link', { name: /Statik/ }).click();
  await admin.getByRole('button', { name: 'Yetkiler' }).click();
  await admin.getByRole('button', { name: 'Zeynep Görüntüleyici yetkisini kaldır' }).click();
  await expect(admin.getByText('yönetici dışında kimsenin yetkisi yok')).toBeVisible();
  await admin.context().close();

  const viewer = await session(browser, 'viewer');
  await viewer.goto(`/projects/${project.id}`);
  await expect(viewer.getByText('size henüz klasör yetkisi verilmedi')).toBeVisible();
  await viewer.context().close();
});

test('temizlik: proje arşivlenir', async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});
