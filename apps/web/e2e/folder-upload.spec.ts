import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// Klasör yükleme (dilim 1.7d): klasör ağacı hedefte oluşur, dosyalar yerlerine yüklenir
test.describe.configure({ mode: 'serial' });

let project: { id: string; rootFolderId: string };
let dir: string;

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

test.beforeAll(async ({ browser }, testInfo) => {
  // Proje/{kok.txt, .DS_Store, Statik/{a.txt, Çelik Detay/b.txt}}
  dir = join(testInfo.outputPath('kaynak'), 'Proje');
  mkdirSync(join(dir, 'Statik', 'Çelik Detay'), { recursive: true });
  writeFileSync(join(dir, 'kok.txt'), 'kök');
  writeFileSync(join(dir, '.DS_Store'), 'sistem');
  writeFileSync(join(dir, 'Statik', 'a.txt'), 'a');
  writeFileSync(join(dir, 'Statik', 'Çelik Detay', 'b.txt'), 'b');

  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: 'E2E Klasör yükleme',
    code: `E2E-FU-${Date.now().toString(36).toUpperCase()}`,
  });
  await admin.context().close();
});

test.afterAll(async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});

test('seçilen klasör ağacıyla yüklenir; sistem dosyası atlanır', async ({ browser }) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}`);
  await expect(page.getByRole('button', { name: 'Klasör yükle' })).toBeVisible();
  await page.getByTestId('folder-input').setInputFiles(dir);

  for (const name of ['Proje/kok.txt', 'Proje/Statik/a.txt', 'Proje/Statik/Çelik Detay/b.txt'])
    await expect(page.getByTestId(`upload-${name}`)).toHaveAttribute('data-status', 'done');
  await expect(page.getByTestId('upload-Proje/.DS_Store')).toHaveCount(0);

  await page.getByRole('link', { name: '📁 Proje', exact: true }).click();
  await expect(page.getByTestId('doc-kok.txt')).toBeVisible();
  await expect(page.getByTestId('doc-.DS_Store')).toHaveCount(0);
  await page.getByRole('link', { name: /Statik/ }).click();
  await expect(page.getByTestId('doc-a.txt')).toBeVisible();
  await page.getByRole('link', { name: /Çelik Detay/ }).click();
  await expect(page.getByTestId('doc-b.txt')).toBeVisible();
  await page.context().close();
});

test('aynı klasör tekrar yüklenince klasörler yeniden kullanılır, dosyalar yeni sürüm olur', async ({
  browser,
}) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}`);
  await page.getByTestId('folder-input').setInputFiles(dir);
  const b = page.getByTestId('upload-Proje/Statik/Çelik Detay/b.txt');
  await expect(b).toHaveAttribute('data-status', 'done');
  await expect(b).toContainText('yeni sürüm');
  // Tek "Proje" klasörü
  await expect(page.getByRole('link', { name: '📁 Proje', exact: true })).toHaveCount(1);
  await page.getByRole('link', { name: '📁 Proje', exact: true }).click();
  await expect(page.getByTestId('doc-kok.txt')).toContainText('v2');
  await page.context().close();
});
