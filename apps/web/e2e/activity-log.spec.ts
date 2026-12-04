import { readFile } from 'node:fs/promises';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// Proje işlem kaydı (dilim 2.11a, ADR 0025)
test.describe.configure({ mode: 'serial' });

let project: { id: string; rootFolderId: string; code: string };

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
    name: 'E2E İşlem kaydı',
    code: `E2E-AL-${Date.now().toString(36).toUpperCase()}`,
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'editor@cde.local',
    rootLevel: 'edit',
  });
  const folder = await api<{ id: string }>(admin, 'POST', '/folders', {
    parentId: project.rootFolderId,
    name: 'Çizimler',
  });
  const members = await api<{ userId: string; username: string }[]>(
    admin,
    'GET',
    `/projects/${project.id}/members`,
  );
  const editor = members.find((m) => m.username === 'editor');
  if (!editor) throw new Error('editor yok');
  await api(admin, 'PUT', `/folders/${folder.id}/permissions`, {
    principalType: 'member',
    principalId: editor.userId,
    level: 'manage',
  });
  await admin.context().close();
});

test('yönetici kaydı görür, kategoriye göre süzer ve CSV indirir', async ({ browser }) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}`);
  await page.getByRole('tab', { name: 'İşlem kaydı' }).click();
  const rows = page.getByTestId('activity-row');
  await expect(
    rows.filter({ hasText: 'Klasör oluşturuldu' }).filter({ hasText: 'Çizimler' }),
  ).toHaveCount(1);
  await expect(rows.filter({ hasText: 'Üye eklendi' })).toHaveCount(1);

  await page.getByRole('combobox', { name: 'Kategori' }).click();
  await page.getByRole('option', { name: 'Yetkiler', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(rows.filter({ hasText: 'Klasör yetkisi verildi' }).first()).toBeVisible();
  await expect(rows.filter({ hasText: 'Klasör oluşturuldu' })).toHaveCount(0);
  await expect(rows.filter({ hasText: 'Üye eklendi' })).toHaveCount(0);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Dışa aktar (CSV)' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/_islem-kaydi_\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readFile((await download.path()) ?? '', 'utf8');
  expect(csv).toContain('"Yetkiler";"Klasör yetkisi verildi"');
  expect(csv).not.toContain('Klasör oluşturuldu');
  await page.context().close();
});

test('proje yöneticisi olmayan sekmeyi görmez', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await expect(page.getByRole('tab', { name: 'Dosyalar' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'İşlem kaydı' })).toHaveCount(0);
  await page.goto(`/projects/${project.id}/activity`);
  await expect(page.getByText('İşlem kaydını yalnızca proje yöneticisi görür.')).toBeVisible();
  await page.context().close();
});
