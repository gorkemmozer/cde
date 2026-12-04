import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// Toplu indirme (ZIP) – dilim 2.10c, ADR 0022
test.describe.configure({ mode: 'serial' });

const sample = (name: string) =>
  fileURLToPath(new URL(`../../../samples/${name}`, import.meta.url));
const A = 'revizyon-A.pdf';
const B = 'revizyon-B.pdf';
let project: { id: string; rootFolderId: string };
let cizimler = '';

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

test.beforeAll(async ({ browser }) => {
  for (const u of ['editor', 'viewer']) await (await session(browser, u)).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: 'E2E ZIP',
    code: `E2E-ZD-${Date.now().toString(36).toUpperCase()}`,
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'editor@cde.local',
    rootLevel: 'edit',
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'viewer@cde.local',
    rootLevel: 'view',
  });
  cizimler = (
    await api<{ id: string }>(admin, 'POST', '/folders', {
      parentId: project.rootFolderId,
      name: 'Çizimler',
    })
  ).id;
  await admin.context().close();
});

test('editor dosya ve klasör seçip adına sürüm ekleyerek ZIP indirir', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}/folders/${cizimler}`);
  await page.getByTestId('file-input').setInputFiles(sample(B));
  await expect(page.getByTestId(`doc-${B}`)).toBeVisible();
  await page.goto(`/projects/${project.id}`);
  await page.getByTestId('file-input').setInputFiles(sample(A));
  await expect(page.getByTestId(`doc-${A}`)).toBeVisible();

  await page.getByLabel(`${A} seç`).check();
  await page.getByLabel('Çizimler klasörünü seç').check();
  await page.getByRole('button', { name: 'İndir (2)' }).click();
  const modal = page.getByRole('dialog', { name: 'Dosyaları indir' });
  await expect(modal.getByTestId('zip-summary')).toContainText(
    '1 dosya ve 1 klasör (alt klasörleriyle)',
  );
  await modal.getByRole('switch', { name: 'Dosya adına öznitelik değerleri ekle' }).click();
  await modal.getByRole('combobox', { name: 'Öznitelikler' }).click();
  await page.getByRole('option', { name: 'Sürüm', exact: true }).click();
  await page.keyboard.press('Escape');
  await modal.getByRole('combobox', { name: 'Ayraç' }).click();
  await page.getByRole('option', { name: 'Tire (-)', exact: true }).click();
  await expect(modal.getByTestId('zip-name-format')).toHaveText('Biçim: revizyon-A-Sürüm.pdf');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    modal.getByRole('button', { name: 'İndir' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^Dosyalar_\d{8}_\d{2}\.\d{2}\.zip$/);
  const zip = await readFile((await download.path()) ?? '');
  expect(zip.subarray(0, 2).toString()).toBe('PK');
  // Merkez dizindeki adlar UTF-8 (Türkçe klasör adı)
  expect(zip.includes(Buffer.from('revizyon-A-v1.pdf'))).toBe(true);
  expect(zip.includes(Buffer.from(`Çizimler/${B}`))).toBe(true);
  await expect(modal).toBeHidden();
  // İndirme sonrası seçim temizlenir
  await expect(page.getByLabel(`${A} seç`)).not.toBeChecked();
  await page.context().close();
});

test('Yalnızca görüntüle seviyesi seçebilir ama indiremez', async ({ browser }) => {
  const page = await session(browser, 'viewer');
  await page.goto(`/projects/${project.id}`);
  await page.getByLabel(`${A} seç`).check();
  await page.getByLabel('Çizimler klasörünü seç').check();
  await expect(page.getByRole('button', { name: /^İndir/ })).toHaveCount(0);
  await page.context().close();
});
