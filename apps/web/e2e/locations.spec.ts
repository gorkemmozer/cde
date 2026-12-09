import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// Konumlar (dilim 2.11c, ADR 0028): ayarlarda ağaç, içe aktarma, Issue'da seçim ve süzgeç
test.describe.configure({ mode: 'serial' });

const RUN = Date.now().toString(36).toUpperCase();
let project: { id: string };

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

test.beforeAll(async ({ browser }) => {
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: `E2E Konum ${RUN}`,
    code: `E2E-LC-${RUN}`,
  });
  await admin.context().close();
});

test('yönetici konum ağacını kurar, içe aktarır ve sıralar', async ({ browser }) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}/settings`);
  const panel = page.getByLabel('Locations');
  await expect(panel.getByText('No locations yet.')).toBeVisible();

  await panel.getByRole('button', { name: 'Add location' }).click();
  let dialog = page.getByRole('dialog', { name: 'Add location' });
  await dialog.getByLabel('Name').fill('A Blok');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();

  await panel.getByTestId('location-A Blok').getByRole('button', { name: 'Sub-location' }).click();
  dialog = page.getByRole('dialog', { name: 'Add location' });
  await expect(dialog.getByRole('combobox', { name: 'Parent location' })).toHaveValue('A Blok');
  await dialog.getByLabel('Name').fill('2. Kat');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(panel.getByTestId('location-A Blok/2. Kat')).toBeVisible();

  await panel.getByRole('button', { name: 'Import' }).click();
  dialog = page.getByRole('dialog', { name: 'Import locations' });
  await dialog.getByLabel('Locations').fill('A Blok\n\t1. Kat\n\t\tDaire 3\nB Blok > Zemin');
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(dialog.getByTestId('location-import-result')).toHaveText(
    '4 added, 1 already existed.',
  );
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(panel.getByTestId('location-A Blok/1. Kat/Daire 3')).toBeVisible();

  // 1. Kat sona eklendi; yukarı alınınca 2. Kat'tan önce gelir
  await panel.getByRole('button', { name: 'Move 1. Kat up' }).click();
  await expect
    .poll(async () =>
      (await panel.locator('[data-testid^="location-A Blok/"]').allTextContents()).map((t) =>
        t.replace(/↑↓Sub-locationEdit$/, ''),
      ),
    )
    .toEqual(['1. Kat', 'Daire 3', '2. Kat']);
  await page.context().close();
});

test('Issue konuma bağlanır, yol gösterilir ve üst konumla süzülür', async ({ browser }) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}/issues`);
  await page.getByRole('button', { name: 'Create issue' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create issue' });
  await dialog.getByLabel('Title').fill('Daire 3 banyo sızıntısı');
  await page.getByRole('combobox', { name: 'Issue type' }).click();
  await page.getByRole('option', { name: 'Incomplete work', exact: true }).click();
  await dialog.getByRole('combobox', { name: 'Location' }).fill('Daire');
  await page.getByRole('option', { name: 'A Blok > 1. Kat > Daire 3', exact: true }).click();
  await dialog.getByRole('button', { name: 'Create' }).click();

  const drawer = page.getByRole('region', { name: 'Issue #1' });
  await expect(drawer.getByTestId('issue-fields')).toContainText('A Blok > 1. Kat > Daire 3');
  await drawer.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  const filters = page.getByRole('dialog', { name: 'Filters' });
  await filters.getByRole('combobox', { name: 'Location' }).click();
  await page.getByRole('option', { name: 'B Blok', exact: true }).click();
  await filters.getByRole('heading', { name: 'Filters' }).click(); // açılır listeyi kapat
  await filters.getByRole('button', { name: 'Done' }).click();
  await expect(filters).toBeHidden();
  await expect(page.getByTestId('issue-1')).toHaveCount(0);

  await page.getByRole('button', { name: 'Remove Location filter' }).click();
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await filters.getByRole('combobox', { name: 'Location' }).click();
  await page.getByRole('option', { name: 'A Blok', exact: true }).click();
  await filters.getByRole('heading', { name: 'Filters' }).click(); // açılır listeyi kapat
  await filters.getByRole('button', { name: 'Done' }).click();
  await expect(filters).toBeHidden();
  await expect(page.getByTestId('issue-1')).toBeVisible();

  // Kullanılan konum silinemez
  await page.goto(`/projects/${project.id}/settings`);
  const panel = page.getByLabel('Locations');
  await panel.getByRole('button', { name: 'Delete location A Blok' }).click();
  await expect(panel.getByText(/Issue'da kullanılıyor/)).toBeVisible();
  await page.context().close();
});
