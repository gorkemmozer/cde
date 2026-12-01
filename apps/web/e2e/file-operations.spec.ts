import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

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
  await page.getByRole('button', { name: `${name} işlemleri` }).click();
  await page.getByRole('menuitem', { name: item }).click();
};

test('hazırlık: proje, Arşiv klasörü, editor (Düzenle) ve viewer', async ({ browser }) => {
  for (const u of ['editor', 'viewer']) await (await session(browser, u)).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: 'E2E Dosya işlemleri',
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

  await menu(page, 'cok-sayfali-3.pdf', 'Yeniden adlandır');
  const dialog = page.getByRole('dialog', { name: 'Dosyayı yeniden adlandır' });
  await dialog.getByLabel('Yeni ad').fill('Kesitler ÇŞ.pdf');
  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByTestId('doc-Kesitler ÇŞ.pdf')).toBeVisible();

  await menu(page, 'Kesitler ÇŞ.pdf', 'Kilitle');
  await expect(page.getByLabel('Kilitli: Mehmet Düzenleyici')).toBeVisible();
  await page.context().close();

  const viewer = await session(browser, 'viewer');
  await viewer.goto(`/projects/${project.id}`);
  await expect(viewer.getByLabel('Kilitli: Mehmet Düzenleyici')).toBeVisible();
  await viewer.getByRole('button', { name: 'Kesitler ÇŞ.pdf işlemleri' }).click();
  await expect(viewer.getByRole('menuitem', { name: 'Kopyala' })).toBeVisible();
  await expect(viewer.getByRole('menuitem', { name: 'Sil' })).toHaveCount(0);
  await viewer.context().close();
});

test("editor kilidi açar, dosyayı Arşiv'e taşır ve önceki sürümü güncel yapar", async ({
  browser,
}) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await menu(page, 'Kesitler ÇŞ.pdf', 'Kilidi aç');
  await expect(page.getByLabel('Kilitli: Mehmet Düzenleyici')).toHaveCount(0);

  await menu(page, 'Kesitler ÇŞ.pdf', 'Taşı');
  const picker = page.getByRole('dialog', { name: '"Kesitler ÇŞ.pdf" dosyasını taşı' });
  // Kaynak klasöre taşınamaz
  await expect(picker.getByRole('button', { name: 'Buraya taşı' })).toBeDisabled();
  await picker.getByRole('button', { name: 'Arşiv klasörüne gir' }).click();
  await expect(picker.getByText('Hedef: Arşiv')).toBeVisible();
  await picker.getByRole('button', { name: 'Buraya taşı' }).click();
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

  await page.getByRole('button', { name: 'Kesitler ÇŞ.pdf sürüm geçmişi' }).click();
  await page.getByRole('button', { name: 'v1 güncel yap' }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByTestId('version-3')).toContainText('v1 sürümünden');
  await expect(drawer.getByRole('button', { name: 'v2 güncel yap' })).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'v3 güncel yap' })).toHaveCount(0);
  await page.context().close();
});

test('silinen dosya "Silinenler"den geri yüklenir', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await page.getByRole('link', { name: /Arşiv/ }).click();
  page.once('dialog', (d) => void d.accept());
  await menu(page, 'Kesitler ÇŞ.pdf', 'Sil');
  await expect(page.getByTestId('doc-Kesitler ÇŞ.pdf')).toHaveCount(0);

  await page.getByRole('button', { name: 'Silinenler' }).click();
  const trash = page.getByRole('dialog', { name: 'Silinenler' });
  await expect(trash.getByTestId('trash-Kesitler ÇŞ.pdf')).toContainText('Mehmet Düzenleyici');
  await trash.getByRole('button', { name: 'Kesitler ÇŞ.pdf geri yükle' }).click();
  await expect(trash.getByText('Bu klasörde silinmiş öğe yok.')).toBeVisible();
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
  await expect(editor.getByRole('button', { name: 'Arşiv işlemleri' })).toHaveCount(0);
  await editor.context().close();

  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}`);
  await menu(page, 'Arşiv', 'Yeniden adlandır');
  const dialog = page.getByRole('dialog', { name: 'Klasörü yeniden adlandır' });
  await dialog.getByLabel('Yeni ad').fill('Eski Paftalar');
  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByRole('link', { name: /Eski Paftalar/ })).toBeVisible();

  page.once('dialog', (d) => void d.accept());
  await menu(page, 'Eski Paftalar', 'Sil');
  await expect(page.getByRole('link', { name: /Eski Paftalar/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Silinenler' }).click();
  await page.getByRole('button', { name: 'Eski Paftalar geri yükle' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: /Eski Paftalar/ })).toBeVisible();
  await page.context().close();
});

test('temizlik: proje arşivlenir', async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});
