import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, folderAction, login, openFile } from './helpers.js';

// Dosya işlemleri (ADR 0011, dilim 1.7c): adlandır, kilitle, taşı, sürümü güncel yap, sil/geri yükle
test.describe.configure({ mode: 'serial' });

const PDF = fileURLToPath(new URL('../../../samples/cok-sayfali-3.pdf', import.meta.url));
let project: { id: string; rootFolderId: string };

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

const menu = async (page: Page, name: string, item: string) => {
  await page.getByRole('button', { name: `Actions for ${name}` }).click();
  await page.getByRole('menuitem', { name: item }).click();
};

test('hazırlık: proje, Arşiv klasörü, editor (Düzenle) ve viewer', async ({ browser }) => {
  for (const u of ['editor', 'viewer']) await (await session(browser, u)).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: 'Actions for E2E Dosya',
    code: `E2E-FO-${Date.now().toString(36).toUpperCase()}`,
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'editor@cde.local',
    rootLevel: 'edit',
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'viewer@cde.local',
    rootLevel: 'download',
  });
  await api(admin, 'POST', '/folders', { parentId: project.rootFolderId, name: 'Arşiv' });
  await admin.context().close();
});

test('editor yükler, yeniden adlandırır ve kilitler; viewer kilidi görür', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await page.getByTestId('file-input').setInputFiles(PDF);
  await expect(page.getByTestId('doc-cok-sayfali-3.pdf')).toBeVisible();

  await menu(page, 'cok-sayfali-3.pdf', 'Rename');
  const dialog = page.getByRole('dialog', { name: 'Rename file' });
  await dialog.getByLabel('New name').fill('Kesitler ÇŞ.pdf');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('doc-Kesitler ÇŞ.pdf')).toBeVisible();

  await menu(page, 'Kesitler ÇŞ.pdf', 'Lock');
  await expect(page.getByLabel('Locked: Mehmet Düzenleyici')).toBeVisible();
  await page.context().close();

  const viewer = await session(browser, 'viewer');
  await viewer.goto(`/projects/${project.id}`);
  await expect(viewer.getByLabel('Locked: Mehmet Düzenleyici')).toBeVisible();
  await viewer.getByRole('button', { name: 'Actions for Kesitler ÇŞ.pdf' }).click();
  await expect(viewer.getByRole('menuitem', { name: 'Copy' })).toBeVisible();
  await expect(viewer.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0);
  await viewer.context().close();
});

test("editor kilidi açar, dosyayı Arşiv'e taşır ve önceki sürümü güncel yapar", async ({
  browser,
}) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await menu(page, 'Kesitler ÇŞ.pdf', 'Unlock');
  await expect(page.getByLabel('Locked: Mehmet Düzenleyici')).toHaveCount(0);

  await menu(page, 'Kesitler ÇŞ.pdf', 'Move');
  const picker = page.getByRole('dialog', { name: 'Move "Kesitler ÇŞ.pdf"' });
  // Kaynak klasöre taşınamaz
  await expect(picker.getByRole('button', { name: 'Move here' })).toBeDisabled();
  await picker.getByRole('button', { name: 'Open Arşiv' }).click();
  await expect(picker.getByText('Destination: Arşiv')).toBeVisible();
  await picker.getByRole('button', { name: 'Move here' }).click();
  await expect(page.getByTestId('doc-Kesitler ÇŞ.pdf')).toHaveCount(0);

  await page.getByRole('link', { name: /Arşiv/ }).click();
  await expect(page.getByTestId('doc-Kesitler ÇŞ.pdf')).toBeVisible();
  // Aynı adla ikinci sürüm
  await page.getByTestId('file-input').setInputFiles({
    name: 'Kesitler ÇŞ.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 ikinci sürüm'),
  });
  await expect(page.getByTestId('doc-Kesitler ÇŞ.pdf')).toContainText('v2');

  const drawer = await openFile(page, 'Kesitler ÇŞ.pdf', 'Versions');
  await drawer.getByRole('button', { name: 'Make v1 current' }).click();
  await expect(drawer.getByTestId('version-3')).toContainText('From v1');
  await expect(drawer.getByRole('button', { name: 'Make v2 current' })).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Make v3 current' })).toHaveCount(0);
  await page.context().close();
});

test('silinen dosya "Silinenler"den geri yüklenir', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await page.getByRole('link', { name: /Arşiv/ }).click();
  page.once('dialog', (d) => void d.accept());
  await menu(page, 'Kesitler ÇŞ.pdf', 'Delete');
  await expect(page.getByTestId('doc-Kesitler ÇŞ.pdf')).toHaveCount(0);

  await folderAction(page, 'Deleted items');
  const trash = page.getByRole('dialog', { name: 'Deleted items' });
  await expect(trash.getByTestId('trash-Kesitler ÇŞ.pdf')).toContainText('Mehmet Düzenleyici');
  await trash.getByRole('button', { name: 'Restore Kesitler ÇŞ.pdf' }).click();
  await expect(trash.getByText('Nothing has been deleted from this folder.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('doc-Kesitler ÇŞ.pdf')).toBeVisible();
  await page.context().close();
});

test('yönetici klasörü yeniden adlandırır, siler ve geri yükler; editor klasör menüsü görmez', async ({
  browser,
}) => {
  const editor = await session(browser, 'editor');
  await editor.goto(`/projects/${project.id}`);
  await expect(editor.getByRole('link', { name: /Arşiv/ })).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Actions for Arşiv' })).toHaveCount(0);
  await editor.context().close();

  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}`);
  await menu(page, 'Arşiv', 'Rename');
  const dialog = page.getByRole('dialog', { name: 'Rename folder' });
  await dialog.getByLabel('New name').fill('Eski Paftalar');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('link', { name: /Eski Paftalar/ })).toBeVisible();

  page.once('dialog', (d) => void d.accept());
  await menu(page, 'Eski Paftalar', 'Delete');
  await expect(page.getByRole('link', { name: /Eski Paftalar/ })).toHaveCount(0);
  await folderAction(page, 'Deleted items');
  await page.getByRole('button', { name: 'Restore Eski Paftalar' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: /Eski Paftalar/ })).toBeVisible();
  await page.context().close();
});

test('temizlik: proje arşivlenir', async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});
