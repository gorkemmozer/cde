import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login, sidebarLink, folderAction } from './helpers.js';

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
  await expect(
    viewer.getByText("You haven't been given access to any folder", { exact: false }),
  ).toBeVisible();
  await viewer.context().close();
});

test('yönetici Statik klasöründe viewer\'a "Görüntüle + İndir" verir', async ({ browser }) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}`);
  await page.getByRole('link', { name: /Statik/ }).click();
  await folderAction(page, 'Permissions');
  const drawer = page.getByRole('dialog', { name: 'Permissions: Statik' });
  await expect(drawer.getByText('No one but the admins has permissions')).toBeVisible();

  await drawer.getByRole('combobox', { name: 'Permission target', exact: true }).click();
  await page.getByRole('option', { name: 'Zeynep Görüntüleyici' }).click();
  await drawer.getByRole('combobox', { name: 'Permission to grant' }).click();
  await page.getByRole('option', { name: 'View + download' }).click();
  await drawer.getByRole('button', { name: 'Grant' }).click();

  const row = drawer.getByTestId('permission-Zeynep Görüntüleyici');
  await expect(row).toContainText('This folder');
  await expect(
    drawer.getByRole('combobox', { name: 'Zeynep Görüntüleyici permission' }),
  ).toHaveValue('View + download');
  await page.context().close();
});

test("viewer yalnızca Statik'i görür; kökün içeriğini görmez", async ({ browser }) => {
  const page = await session(browser, 'viewer');
  await page.goto(`/projects/${project.id}`);
  await expect(
    page.getByText("can't see the contents of this folder", { exact: false }),
  ).toBeVisible();
  await page.getByRole('link', { name: /Statik/ }).click();
  await expect(page.getByText('This folder is empty')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New folder' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Folder actions' })).toBeVisible();
  await page.getByRole('button', { name: 'Folder actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Permissions' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(sidebarLink(page, 'Permission report')).toHaveCount(0);
  await page.context().close();
});

test('yetki raporu etkin seviyeleri gösterir ve CSV indirilir', async ({ browser }) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}`);
  await sidebarLink(page, 'Permission report').click();
  const statik = page.getByTestId('report-Statik');
  await expect(statik).toContainText('Download');
  await expect(statik).toContainText('Manage');
  await expect(page.getByTestId('report-Project Files')).toContainText('—');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`${project.code}-permission-report.csv`);
  await page.context().close();
});

test('yetki kaldırılınca viewer yeniden hiçbir klasörü görmez', async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await admin.goto(`/projects/${project.id}`);
  await admin.getByRole('link', { name: /Statik/ }).click();
  await folderAction(admin, 'Permissions');
  await admin.getByRole('button', { name: 'Remove permission for Zeynep Görüntüleyici' }).click();
  await expect(admin.getByText('No one but the admins has permissions')).toBeVisible();
  await admin.context().close();

  const viewer = await session(browser, 'viewer');
  await viewer.goto(`/projects/${project.id}`);
  await expect(
    viewer.getByText("You haven't been given access to any folder", { exact: false }),
  ).toBeVisible();
  await viewer.context().close();
});

test('temizlik: proje arşivlenir', async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});
