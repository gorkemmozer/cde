import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login, sidebarLink } from './helpers.js';

// Araç yetkileri ve bildirim zili (ADR 0013, dilim 2.2)
test.describe.configure({ mode: 'serial' });

let project: { id: string };

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

test.beforeAll(async ({ browser }) => {
  await (await session(browser, 'editor')).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: 'E2E Araç yetkileri',
    code: `E2E-TL-${Date.now().toString(36).toUpperCase()}`,
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, { email: 'editor@cde.local' });
  await admin.context().close();
});

test.afterAll(async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});

test('yeni üyenin araç yetkisi yok; "Ayarlar" sekmesi yöneticiye özel', async ({ browser }) => {
  const page = await session(browser, 'editor');
  expect(await api(page, 'GET', `/projects/${project.id}/tools/me`)).toEqual({
    issues: 'none',
    rfis: 'none',
  });
  await page.goto(`/projects/${project.id}`);
  await expect(sidebarLink(page, 'People')).toBeVisible();
  await expect(sidebarLink(page, 'Project settings')).toHaveCount(0);
  await page.context().close();
});

test('yönetici "Tüm üyeler"e Issues yetkisi verir, değiştirir ve kaldırır', async ({ browser }) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}`);
  await sidebarLink(page, 'Project settings').click();
  const panel = page.getByRole('region', { name: 'Sorunlar (Issues) yetkileri' });
  await expect(panel.getByText('Yönetici dışında kimsenin bu araçta yetkisi yok.')).toBeVisible();

  await panel.getByRole('combobox', { name: 'Araç yetkisi hedef türü' }).click();
  await page.getByRole('option', { name: 'All members' }).click();
  await panel.getByRole('combobox', { name: 'Araç yetkisi seviyesi' }).click();
  await page.getByRole('option', { name: 'Tüm görünürlük' }).click();
  await panel.getByRole('button', { name: 'Yetki ver' }).click();
  const row = panel.getByTestId('tool-permission-All members');
  await expect(row).toContainText('Tüm görünürlük');

  const editor = await session(browser, 'editor');
  expect(await api(editor, 'GET', `/projects/${project.id}/tools/me`)).toEqual({
    issues: 'full',
    rfis: 'none',
  });

  await row.getByRole('combobox', { name: 'All members araç yetkisi' }).click();
  await page.getByRole('option', { name: 'Sorunları yönet' }).click();
  await expect(row).toContainText('Sorunları yönet');
  expect(await api(editor, 'GET', `/projects/${project.id}/tools/me`)).toEqual({
    issues: 'manage',
    rfis: 'none',
  });

  await panel.getByRole('button', { name: 'All members araç yetkisini kaldır' }).click();
  await expect(panel.getByText('Yönetici dışında kimsenin bu araçta yetkisi yok.')).toBeVisible();
  expect(await api(editor, 'GET', `/projects/${project.id}/tools/me`)).toEqual({
    issues: 'none',
    rfis: 'none',
  });
  await editor.context().close();
  await page.context().close();
});

test('bildirim zili açılır, e-posta ayarları kaydedilir', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await page.getByRole('button', { name: 'Email settings' }).click();
  const modal = page.getByRole('dialog', { name: 'Email settings' });
  await modal.getByRole('combobox', { name: 'Klasör abonelikleri' }).click();
  await page.getByRole('option', { name: 'Günlük özet', exact: true }).click();
  await modal.getByRole('combobox', { name: 'Digest time' }).click();
  await page.getByRole('option', { name: '18:00', exact: true }).click();
  await expect(modal.getByRole('combobox', { name: 'Digest time' })).toHaveValue('18:00');
  await expect
    .poll(() => api(page, 'GET', '/me/notification-settings'))
    .toEqual({ issues: 'immediate', rfis: 'immediate', files: 'daily', digestHour: 18 });
  // Diğer testler için geri al
  await api(page, 'PUT', '/me/notification-settings', { files: 'immediate', digestHour: 8 });
  await page.context().close();
});
