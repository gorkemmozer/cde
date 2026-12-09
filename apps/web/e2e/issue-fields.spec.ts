import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// Issue ayarları ve alanlar (dilim 2.6a): özel alan, tip başına zorunlu/gizli alan, kök neden,
// durum etkinliği
test.describe.configure({ mode: 'serial' });

const code = `E2E-IF-${Date.now().toString(36).toUpperCase()}`;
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
  await (await session(browser, 'editor')).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', { name: `E2E Alanlar ${code}`, code });
  await api(admin, 'POST', `/projects/${project.id}/members`, { email: 'editor@cde.local' });
  await api(admin, 'PUT', `/projects/${project.id}/tools/issues/permissions`, {
    principalType: 'all',
    principalId: 'all',
    level: 'full',
  });
  await admin.context().close();
});

test.afterAll(async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});

test('yönetici özel alan ekler, tipte zorunlu/gizli alanları ve durumları ayarlar', async ({
  browser,
}) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}/settings`);

  await page.getByLabel('New field name').fill('Blok');
  await pick(page, 'New field type', 'Drop-down list');
  await page.getByLabel('Options').fill('A Blok\nB Blok');
  await page.getByRole('button', { name: 'Add field' }).click();
  await expect(page.getByTestId('custom-field-Blok')).toContainText('A Blok, B Blok');

  await page.getByRole('button', { name: 'Incomplete work fields' }).click();
  const modal = page.getByRole('dialog', { name: 'Fields: Incomplete work' });
  await modal.getByLabel('Due date required').check();
  await modal.getByLabel('Priority hidden').check();
  // Gizli alan zorunlu yapılamaz
  await expect(modal.getByLabel('Priority required')).toBeDisabled();
  await expect(modal.getByLabel('Blok required')).toBeDisabled();
  await modal.getByLabel('Blok in this type').check();
  await modal.getByLabel('Blok required').check();
  await modal.getByRole('button', { name: 'Save' }).click();
  await expect(modal).toBeHidden();

  // Durum: "Devam ediyor" etkinleşir; Açık kapatılamaz
  await expect(page.getByLabel('Open status active')).toBeDisabled();
  await page.getByLabel('In progress status active').click({ force: true });
  await expect(page.getByLabel('In progress status active')).toBeChecked();

  // Kök neden pasife alınır
  const tasarim = page.getByTestId('root-cause-category-Design');
  await tasarim.getByLabel('Missing detail root cause active').click({ force: true });
  await expect(tasarim.getByLabel('Missing detail root cause active')).not.toBeChecked();

  // Sayfa yenilenince ayarlar kalıcı
  await page.reload();
  await expect(page.getByLabel('In progress status active')).toBeChecked();
  await expect(
    page.getByTestId('root-cause-category-Design').getByLabel('Missing detail root cause active'),
  ).not.toBeChecked();
  await page.context().close();
});

test('form tipin alanlarını izler; zorunlu alan eksikse yayımlanmaz', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}/issues`);
  await page.getByRole('button', { name: 'Create issue' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create issue' });
  await dialog.getByLabel('Title').fill('Aks 3 sıva eksik');
  await expect(dialog.getByRole('combobox', { name: 'Priority' })).toBeVisible();
  await pick(page, 'Issue type', 'Incomplete work');
  // Gizli alan kaybolur, tipteki özel alan görünür
  await expect(dialog.getByRole('combobox', { name: 'Priority' })).toHaveCount(0);
  await expect(dialog.getByRole('combobox', { name: 'Blok' })).toBeVisible();

  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toContainText('Required fields are missing: Due date, Blok');

  // Pasif kök neden listede yok
  await dialog.getByRole('combobox', { name: 'Root cause' }).click();
  await expect(page.getByRole('option', { name: 'Missing detail' })).toHaveCount(0);
  await page.getByRole('option', { name: 'Workmanship error', exact: true }).click();
  await dialog.getByLabel('Due date').fill('2027-01-15');
  await pick(page, 'Blok', 'B Blok');
  await dialog.getByRole('button', { name: 'Create' }).click();

  const drawer = page.getByRole('region', { name: 'Issue #1' });
  const fields = drawer.getByTestId('issue-fields');
  await expect(fields).toContainText('B Blok');
  await expect(fields).toContainText('Quality › Workmanship error');
  await expect(fields).not.toContainText('Priority');

  // Etkinleştirilen durum seçilebilir
  // Liste süzgecinde de "Status" var: inspector'la sınırlanır
  await drawer.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: 'In progress', exact: true }).click();
  await expect(fields).toContainText('In progress');

  // Düzenlemede özel alan değişir, etkinlikte adıyla görünür
  await drawer.getByRole('button', { name: 'Edit' }).click();
  await pick(page, 'Blok', 'A Blok');
  await drawer.getByRole('button', { name: 'Save' }).click();
  await expect(fields).toContainText('A Blok');
  await drawer.getByRole('radio', { name: /Activity/ }).click();
  await expect(drawer.getByTestId('issue-activity')).toContainText(
    'changed "Blok": B Blok → A Blok',
  );
  await page.context().close();
});
