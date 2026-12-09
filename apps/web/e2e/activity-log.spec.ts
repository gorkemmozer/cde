import { readFile } from 'node:fs/promises';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login, sidebarLink } from './helpers.js';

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
  await sidebarLink(page, 'Activity log').click();
  const rows = page.getByTestId('activity-row');
  await expect(
    rows.filter({ hasText: 'Folder created' }).filter({ hasText: 'Çizimler' }),
  ).toHaveCount(1);
  await expect(rows.filter({ hasText: 'Member added' })).toHaveCount(1);

  await page.getByRole('combobox', { name: 'Category' }).click();
  await page.getByRole('option', { name: 'Permissions', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(rows.filter({ hasText: 'Folder permission granted' }).first()).toBeVisible();
  await expect(rows.filter({ hasText: 'Folder created' })).toHaveCount(0);
  await expect(rows.filter({ hasText: 'Member added' })).toHaveCount(0);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/_activity-log_\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readFile((await download.path()) ?? '', 'utf8');
  expect(csv).toContain('"Permissions";"Folder permission granted"');
  expect(csv).not.toContain('Folder created');
  await page.context().close();
});

test('proje yöneticisi olmayan sekmeyi görmez', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await expect(sidebarLink(page, 'Files')).toBeVisible();
  await expect(sidebarLink(page, 'Activity log')).toHaveCount(0);
  await page.goto(`/projects/${project.id}/activity`);
  await expect(page.getByText('Only project admins can see the activity log.')).toBeVisible();
  await page.context().close();
});
