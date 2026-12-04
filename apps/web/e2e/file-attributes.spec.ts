import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// Dosya öznitelikleri ve ayrıntılar paneli (dilim 2.10a, ADR 0020)
test.describe.configure({ mode: 'serial' });

const sample = (name: string) =>
  fileURLToPath(new URL(`../../../samples/${name}`, import.meta.url));
const A = 'revizyon-A.pdf';
const B = 'revizyon-B.pdf';
let project: { id: string; rootFolderId: string };

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

const pick = async (scope: Page | ReturnType<Page['getByRole']>, box: string, option: string) => {
  await scope.getByRole('combobox', { name: box, exact: true }).click();
  const page = 'page' in scope ? scope.page() : scope;
  await page.getByRole('option', { name: option, exact: true }).click();
};

test.beforeAll(async ({ browser }) => {
  for (const u of ['editor', 'viewer']) await (await session(browser, u)).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: 'E2E Öznitelikler',
    code: `E2E-FA-${Date.now().toString(36).toUpperCase()}`,
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'editor@cde.local',
    rootLevel: 'edit',
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'viewer@cde.local',
    rootLevel: 'download',
  });
  await api(admin, 'POST', '/folders', { parentId: project.rootFolderId, name: 'Çizimler' });
  await admin.context().close();
});

test('yönetici öznitelik tanımlar, klasöre ekler; zorunlu boş değer "Eksik" görünür', async ({
  browser,
}) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}/settings`);
  const settings = page.getByLabel('Dosya öznitelikleri');

  await settings.getByRole('button', { name: 'Öznitelik oluştur' }).click();
  let dialog = page.getByRole('dialog', { name: 'Yeni öznitelik' });
  await dialog.getByLabel('Ad').fill('Disiplin');
  await pick(dialog, 'Öznitelik türü', 'Açılır liste');
  await dialog.getByLabel('Değerler').fill('Mimari\nStatik');
  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByTestId('file-attribute-Disiplin')).toContainText('Mimari, Statik');

  await settings.getByRole('button', { name: 'Öznitelik oluştur' }).click();
  dialog = page.getByRole('dialog', { name: 'Yeni öznitelik' });
  await dialog.getByLabel('Ad').fill('Onay tarihi');
  await pick(dialog, 'Öznitelik türü', 'Tarih');
  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByTestId('file-attribute-Onay tarihi')).toBeVisible();

  await page.goto(`/projects/${project.id}`);
  await page.getByRole('button', { name: 'Öznitelikler', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Öznitelikler: Proje Dosyaları' });
  await modal.getByRole('switch', { name: 'Üst klasörden devral' }).click();
  await modal.getByLabel('Disiplin klasörde').check();
  await modal.getByLabel('Disiplin zorunlu').check();
  await modal.getByLabel('Onay tarihi klasörde').check();
  await modal.getByRole('button', { name: 'Kaydet' }).click();
  await expect(modal).toBeHidden();

  for (const f of [A, B]) {
    await page.getByTestId('file-input').setInputFiles(sample(f));
    await expect(page.getByTestId(`doc-${f}`)).toBeVisible();
  }
  await expect(page.getByTestId(`attr-${A}-Disiplin`)).toHaveText('Eksik');
  await expect(page.getByTestId(`attr-${B}-Onay tarihi`)).toHaveText('—');

  // Alt klasör üst klasörün ayarını devralır
  await page.getByRole('link', { name: 'Çizimler' }).click();
  await page.getByRole('button', { name: 'Öznitelikler', exact: true }).click();
  await expect(
    page
      .getByRole('dialog', { name: 'Öznitelikler: Çizimler' })
      .getByText('Üst klasörden devral (Proje Dosyaları)'),
  ).toBeVisible();
  await page.context().close();
});

test('editor ayrıntılar panelinden ve toplu düzenlemeyle değer girer', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);

  await page.getByRole('button', { name: `${A} işlemleri` }).click();
  await page.getByRole('menuitem', { name: 'Ayrıntılar' }).click();
  const drawer = page.getByRole('dialog', { name: A });
  await expect(drawer.getByTestId('document-details')).toContainText('Proje Dosyaları');
  await pick(drawer, 'Disiplin', 'Mimari');
  await drawer.getByLabel('Onay tarihi').fill('2026-03-15');
  await drawer.getByRole('button', { name: 'Öznitelikleri kaydet' }).click();
  await expect(page.getByTestId(`attr-${A}-Disiplin`)).toHaveText('Mimari');
  await expect(page.getByTestId(`attr-${A}-Onay tarihi`)).toHaveText('15.03.2026');
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  await page.getByLabel('Tüm dosyaları seç').check();
  await page.getByRole('button', { name: 'Öznitelikleri düzenle (2)' }).click();
  const bulk = page.getByRole('dialog', { name: 'Öznitelikleri düzenle' });
  await pick(bulk, `${B} Disiplin`, 'Statik');
  await bulk.getByLabel(`${A} Onay tarihi`).fill('');
  await expect(bulk.getByText('2 dosyada değişiklik')).toBeVisible();
  await bulk.getByRole('button', { name: 'Kaydet' }).click();
  await expect(bulk).toBeHidden();
  await expect(page.getByTestId(`attr-${B}-Disiplin`)).toHaveText('Statik');
  await expect(page.getByTestId(`attr-${A}-Disiplin`)).toHaveText('Mimari');
  await expect(page.getByTestId(`attr-${A}-Onay tarihi`)).toHaveText('—');
  await page.context().close();
});

test('İndir seviyesindeki kullanıcı değerleri görür ama düzenleyemez', async ({ browser }) => {
  const page = await session(browser, 'viewer');
  await page.goto(`/projects/${project.id}`);
  await expect(page.getByTestId(`attr-${B}-Disiplin`)).toHaveText('Statik');
  // Seçebilir (indirme vb.) ama toplu öznitelik düzenleme düğmesi çıkmaz
  await page.getByLabel('Tüm dosyaları seç').check();
  await expect(page.getByRole('button', { name: /Öznitelikleri düzenle/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Öznitelikler', exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: `${B} işlemleri` }).click();
  await page.getByRole('menuitem', { name: 'Ayrıntılar' }).click();
  const drawer = page.getByRole('dialog', { name: B });
  await expect(drawer.getByRole('combobox', { name: 'Disiplin' })).toBeDisabled();
  await expect(drawer.getByRole('button', { name: 'Öznitelikleri kaydet' })).toHaveCount(0);
  await page.context().close();
});
