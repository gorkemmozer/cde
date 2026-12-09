import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

test.describe.configure({ mode: 'serial' });

const sample = (n: string) => fileURLToPath(new URL(`../../../samples/${n}`, import.meta.url));
const PDF = '561-MHT-STR-DW-HMB-XXXXX-XXX-L04-S108.pdf';
let project: { id: string; rootFolderId: string; code: string };
let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext({ viewport: { width: 1400, height: 800 } })).newPage();
  await login(page, 'admin');
  await expect(page.getByTestId('current-user')).toBeVisible();
  project = await api(page, 'POST', '/projects', {
    name: 'E2E Arama',
    code: `E2E-SE-${Date.now().toString(36).toUpperCase()}`,
  });
  const folder = await api<{ id: string }>(page, 'POST', '/folders', {
    parentId: project.rootFolderId,
    name: 'Çelik Detaylar',
  });
  await page.goto(`/projects/${project.id}/folders/${folder.id}`);
  await expect(page.getByRole('button', { name: 'Upload files' })).toBeVisible();
  await page
    .getByTestId('file-input')
    .setInputFiles([sample(PDF), sample('BULGARYBAR_2026-07-10.ifc')]);
  await expect(page.locator('[data-status="done"]')).toHaveCount(2, { timeout: 30_000 });
});

test.afterAll(async () => {
  await api(page, 'DELETE', `/projects/${project.id}`);
  await page.context().close();
});

test('"Search or jump to" (Ctrl K) Türkçe büyük harfle arama klasörü bulur', async () => {
  await page.goto(`/projects/${project.id}`);
  await expect(page.getByTestId('project-card')).toContainText(project.code);
  await page.keyboard.press('Control+K');
  const dialog = page.getByRole('dialog', { name: 'Search or jump to' });
  const box = dialog.getByRole('combobox', { name: 'Search or jump to' });
  await box.fill('ÇELİK');
  // The palette finds the folder itself (accent-insensitive) without a full search.
  await expect(dialog.getByRole('option', { name: /Çelik Detaylar/ })).toBeVisible();
  await dialog.getByRole('option', { name: 'Search all files for “ÇELİK”' }).click();
  await expect(page).toHaveURL(/\/search\?q=/);
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('search-results')).toContainText('Çelik Detaylar');
});

test('pafta numarasıyla dosya bulunur, yolu gösterilir ve açılır', async () => {
  await page.goto(`/projects/${project.id}/search?q=s108`);
  const row = page.getByTestId(`result-${PDF}`);
  await expect(row).toContainText('Proje Dosyaları');
  await expect(row).toContainText('Çelik Detaylar');
  await row.getByRole('link', { name: `View ${PDF}` }).click();
  await expect(page.getByTestId('pdf-page')).toHaveText('Page 1 of 1', { timeout: 30_000 });
});

test('yalnızca tür filtresiyle arama', async () => {
  await page.goto(`/projects/${project.id}/search`);
  await expect(page.getByText('Type a name and press Enter, or choose a filter.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Type' }).click();
  await page.getByRole('option', { name: 'IFC' }).click();
  await expect(page).toHaveURL(/type=ifc/);
  await expect(page.getByTestId('search-summary')).toHaveText('0 folders, 1 file');
  await expect(page.getByTestId('result-BULGARYBAR_2026-07-10.ifc')).toBeVisible();
});
