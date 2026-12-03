import { expect, test, type Browser, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { api, login } from './helpers.js';

// Issue listesi (dilim 2.6c): sıralama, süzgeç paneli, kayıtlı süzgeç, toplu silme, dışa aktarma
test.describe.configure({ mode: 'serial' });

const code = `E2E-IL-${Date.now().toString(36).toUpperCase()}`;
let project: { id: string };

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

const titles = (page: Page) =>
  page.locator('[data-testid^="issue-"] td:nth-child(3)').allInnerTexts();

test.beforeAll(async ({ browser }) => {
  await (await session(browser, 'editor')).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', { name: `E2E Liste ${code}`, code });
  await api(admin, 'POST', `/projects/${project.id}/members`, { email: 'editor@cde.local' });
  await api(admin, 'PUT', `/projects/${project.id}/tools/issues/permissions`, {
    principalType: 'all',
    principalId: 'all',
    level: 'full',
  });
  const config = await api<{ categories: { types: { id: string }[] }[] }>(
    admin,
    'GET',
    `/projects/${project.id}/issue-config`,
  );
  const typeId = config.categories[0]?.types[0]?.id;
  await api(admin, 'POST', `/projects/${project.id}/issues`, {
    title: 'Zemin çatlağı',
    typeId,
    priority: 'low',
  });
  await admin.context().close();
  const editor = await session(browser, 'editor');
  for (const [title, priority] of [
    ['Çatı sızıntısı', 'high'],
    ['Asansör kapısı', 'high'],
  ] as const)
    await api(editor, 'POST', `/projects/${project.id}/issues`, { title, typeId, priority });
  await editor.context().close();
});

test.afterAll(async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});

test('sıralama, süzgeç paneli ve kayıtlı süzgeç', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}/issues`);
  await expect(page.getByTestId('issue-3')).toBeVisible();
  // Varsayılan: yeni numara önce; başlığa göre Türkçe sıra
  expect(await titles(page)).toEqual(['Asansör kapısı', 'Çatı sızıntısı', 'Zemin çatlağı']);
  await page.getByRole('button', { name: 'Başlık sütununa göre sırala' }).click();
  await expect(page.getByRole('button', { name: 'Başlık sütununa göre sırala' })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  expect(await titles(page)).toEqual(['Asansör kapısı', 'Çatı sızıntısı', 'Zemin çatlağı']);
  await page.getByRole('button', { name: 'Başlık sütununa göre sırala' }).click();
  await expect(page.getByTestId('issue-1')).toBeVisible();
  expect(await titles(page)).toEqual(['Zemin çatlağı', 'Çatı sızıntısı', 'Asansör kapısı']);

  await page.getByRole('button', { name: 'Süzgeçler', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Süzgeçler' });
  await panel.getByRole('combobox', { name: 'Öncelik' }).click();
  await page.getByRole('option', { name: 'Yüksek', exact: true }).click();
  await panel.getByRole('button', { name: 'Uygula' }).click();
  await expect(page.getByTestId('issue-1')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Süzgeçler (1)' })).toBeVisible();

  await page.getByRole('button', { name: 'Kayıtlı süzgeçler' }).click();
  await page.getByRole('button', { name: 'Bu görünümü kaydet…' }).click();
  const modal = page.getByRole('dialog', { name: 'Süzgeci kaydet' });
  await modal.getByLabel('Ad').fill('Yüksek öncelik');
  // Tüm görünürlük paylaşamaz
  await expect(modal.getByLabel('Projedeki herkesle paylaş')).toHaveCount(0);
  await modal.getByRole('button', { name: 'Kaydet' }).click();
  await expect(modal).toBeHidden();

  await page.getByRole('button', { name: 'Temizle' }).click();
  await expect(page.getByTestId('issue-1')).toBeVisible();
  await page.getByRole('button', { name: 'Kayıtlı süzgeçler' }).click();
  await page
    .getByTestId('saved-filters')
    .getByRole('button', { name: 'Yüksek öncelik', exact: true })
    .click();
  await expect(page.getByTestId('issue-1')).toHaveCount(0);
  await expect(page.getByTestId('issue-2')).toBeVisible();
  await page.context().close();
});

test('seçilenler dışa aktarılır (XLSX ve ayrıntılı PDF)', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}/issues`);
  await page.getByLabel('#2 seç').check();
  await page.getByLabel('#3 seç').check();
  await page.getByRole('button', { name: 'Dışa aktar (2)' }).click();
  const dialog = page.getByRole('dialog', { name: 'Dışa aktar' });
  await expect(dialog).toContainText('Seçilen 2 Issue');
  await dialog.getByLabel('Rapor başlığı').fill('Haftalık özet');
  const [xlsx, request] = await Promise.all([
    page.waitForEvent('download'),
    page.waitForRequest((r) => r.url().endsWith('/issues/export')),
    dialog.getByRole('button', { name: 'Raporu indir' }).click(),
  ]);
  // Seçilenler gönderilir (sunucunun seçimi uyguladığı entegrasyon testinde)
  const sent = request.postDataJSON() as { ids?: string[]; format: string };
  expect(sent.format).toBe('xlsx');
  expect(sent.ids).toHaveLength(2);
  expect(xlsx.suggestedFilename()).toBe('Haftalık özet.xlsx');
  // XLSX bir ZIP arşividir
  const bytes = await readFile((await xlsx.path()) ?? '');
  expect(bytes.subarray(0, 2).toString()).toBe('PK');

  await page.getByRole('button', { name: 'Dışa aktar (2)' }).click();
  await dialog.getByText('PDF', { exact: true }).click();
  await dialog.getByText('Ayrıntılı', { exact: true }).click();
  await expect(dialog.getByLabel('Fotoğraflar')).toBeChecked();
  const [pdf] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Raporu indir' }).click(),
  ]);
  expect(pdf.suggestedFilename()).toBe('Issue raporu.pdf');
  const head = await readFile((await pdf.path()) ?? '');
  expect(head.subarray(0, 5).toString()).toBe('%PDF-');
  await page.context().close();
});

test('toplu silme yetkili olanları siler, diğerlerini nedeniyle listeler', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}/issues`);
  await page.getByLabel('Tümünü seç').check();
  await expect(page.getByTestId('bulk-bar')).toContainText('3 Issue seçili');
  await page.getByRole('button', { name: 'Sil (3)' }).click();
  const confirm = page.getByRole('dialog', { name: '3 Issue silinsin mi?' });
  await confirm.getByLabel('Silme nedeni (isteğe bağlı)').fill('Mükerrer');
  await confirm.getByRole('button', { name: 'Sil', exact: true }).click();
  const result = page.getByTestId('bulk-result');
  await expect(result).toContainText('2 Issue silindi.');
  await expect(result).toContainText('#1: Bu işlem için yetkiniz yok');
  await expect(page.getByTestId('issue-2')).toHaveCount(0);
  await expect(page.getByTestId('issue-1')).toBeVisible();
  await page.context().close();
});
