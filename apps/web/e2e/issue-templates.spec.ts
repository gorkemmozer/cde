import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// Issue şablonları, silme/geri yükleme ve tipe göre görünürlük (dilim 2.6b)
test.describe.configure({ mode: 'serial' });

const code = `E2E-IT-${Date.now().toString(36).toUpperCase()}`;
let project: { id: string };

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

const pick = async (page: Page, combobox: string, option: string) => {
  await page.getByRole('combobox', { name: combobox }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
};

test.beforeAll(async ({ browser }) => {
  for (const u of ['editor', 'viewer']) await (await session(browser, u)).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', { name: `E2E Şablon ${code}`, code });
  for (const u of ['editor', 'viewer'])
    await api(admin, 'POST', `/projects/${project.id}/members`, { email: `${u}@cde.local` });
  const members = await api<{ userId: string; username: string }[]>(
    admin,
    'GET',
    `/projects/${project.id}/members`,
  );
  for (const m of members.filter((x) => x.username !== 'admin'))
    await api(admin, 'PUT', `/projects/${project.id}/tools/issues/permissions`, {
      principalType: 'member',
      principalId: m.userId,
      level: 'full',
    });
  await admin.context().close();
});

test.afterAll(async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});

test('yönetici şablon oluşturur ve bir üyenin görebildiği tipleri sınırlar', async ({
  browser,
}) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}/settings`);

  await page.getByRole('button', { name: 'Create template' }).click();
  const modal = page.getByRole('dialog', { name: 'New template' });
  await modal.getByLabel('Template name').fill('Islak hacim');
  await modal.getByLabel('Title').fill('Su yalıtımı eksik');
  // Şablonda durum ve tarih yok
  await expect(modal.getByRole('combobox', { name: 'Issue status' })).toHaveCount(0);
  await expect(modal.getByLabel('Due date')).toHaveCount(0);
  await pick(page, 'Issue type', 'Incomplete work');
  await pick(page, 'Priority', 'High');
  await modal.getByRole('button', { name: 'Save' }).click();
  await expect(modal).toBeHidden();
  await expect(page.getByTestId('issue-template-Islak hacim')).toContainText('Incomplete work');

  // Görüntüleyici yalnızca Kalite kategorisini görür
  await page.getByRole('button', { name: 'Zeynep Görüntüleyici visible types' }).click();
  const vis = page.getByRole('dialog', { name: /Visible issue types/ });
  await vis.getByLabel('All types (including new ones)').uncheck();
  await vis.getByLabel('Quality category visible').check();
  await vis.getByRole('button', { name: 'Save' }).click();
  await expect(vis).toBeHidden();
  await expect(page.getByRole('button', { name: 'Zeynep Görüntüleyici visible types' })).toHaveText(
    '3 types',
  );
  await page.context().close();
});

test('şablondan Issue açılır; oluşturan nedenle siler, yönetici geri yükler', async ({
  browser,
}) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}/issues`);
  await page.getByRole('button', { name: 'Create issue' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create issue' });
  await pick(page, 'Template', 'Islak hacim');
  await expect(dialog.getByLabel('Title')).toHaveValue('Su yalıtımı eksik');
  await expect(dialog.getByRole('combobox', { name: 'Priority' })).toHaveValue('High');
  await dialog.getByRole('button', { name: 'Create' }).click();

  const drawer = page.getByRole('region', { name: 'Issue #1' });
  await expect(drawer.getByTestId('issue-fields')).toContainText('Quality › Incomplete work');
  await drawer.getByRole('button', { name: 'Delete', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete this issue?' });
  await confirm.getByLabel('Reason (optional)').fill('Mükerrer kayıt');
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(drawer.getByTestId('issue-deleted')).toBeVisible();
  await drawer.getByRole('radio', { name: /Activity/ }).click();
  await expect(drawer.getByTestId('issue-activity')).toContainText(
    'deleted the issue: Mükerrer kayıt',
  );
  // Oluşturan geri yükleyemez
  await expect(drawer.getByRole('button', { name: 'Restore' })).toHaveCount(0);
  await drawer.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('issue-1')).toHaveCount(0);
  await page.getByRole('radio', { name: 'Deleted' }).click();
  await expect(page.getByTestId('issue-1')).toBeVisible();
  await page.context().close();

  const admin = await session(browser, 'admin');
  await admin.goto(`/projects/${project.id}/issues`);
  await admin.getByRole('radio', { name: 'Deleted' }).click();
  await admin.getByTestId('issue-1').click();
  const d = admin.getByRole('region', { name: 'Issue #1' });
  await d.getByRole('button', { name: 'Restore' }).click();
  await expect(d.getByTestId('issue-deleted')).toHaveCount(0);
  await d.getByRole('radio', { name: /Activity/ }).click();
  await expect(d.getByTestId('issue-activity')).toContainText('restored the issue');
  await admin.context().close();
});

test('tipi görünmeyen Issue listede yok; yeni Issue yalnızca görünen tiplerle', async ({
  browser,
}) => {
  const admin = await session(browser, 'admin');
  const config = await api<{
    categories: { name: string; types: { id: string; name: string }[] }[];
  }>(admin, 'GET', `/projects/${project.id}/issue-config`);
  const design = config.categories.find((c) => c.name === 'Design')?.types[0]?.id;
  await api(admin, 'POST', `/projects/${project.id}/issues`, {
    title: 'Tasarım çakışması',
    typeId: design,
  });
  await admin.context().close();

  const page = await session(browser, 'viewer');
  await page.goto(`/projects/${project.id}/issues`);
  await expect(page.getByTestId('issue-1')).toBeVisible();
  await expect(page.getByText('Tasarım çakışması')).toHaveCount(0);
  await page.getByRole('button', { name: 'Create issue' }).click();
  await page.getByRole('combobox', { name: 'Issue type' }).click();
  await expect(page.getByRole('option', { name: 'Incomplete work' })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Design error' })).toHaveCount(0);
  await page.context().close();
});
