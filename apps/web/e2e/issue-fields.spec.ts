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

  await page.getByLabel('Yeni alan adı').fill('Blok');
  await pick(page, 'Yeni alan türü', 'Liste');
  await page.getByLabel('Seçenekler').fill('A Blok\nB Blok');
  await page.getByRole('button', { name: 'Alan ekle' }).click();
  await expect(page.getByTestId('custom-field-Blok')).toContainText('A Blok, B Blok');

  await page.getByRole('button', { name: 'Eksik iş alanları' }).click();
  const modal = page.getByRole('dialog', { name: 'Alanlar: Eksik iş' });
  await modal.getByLabel('Termin zorunlu').check();
  await modal.getByLabel('Öncelik gizli').check();
  // Gizli alan zorunlu yapılamaz
  await expect(modal.getByLabel('Öncelik zorunlu')).toBeDisabled();
  await expect(modal.getByLabel('Blok zorunlu')).toBeDisabled();
  await modal.getByLabel('Blok bu tipte').check();
  await modal.getByLabel('Blok zorunlu').check();
  await modal.getByRole('button', { name: 'Kaydet' }).click();
  await expect(modal).toBeHidden();

  // Durum: "Devam ediyor" etkinleşir; Açık kapatılamaz
  await expect(page.getByLabel('Açık durumu etkin')).toBeDisabled();
  await page.getByLabel('Devam ediyor durumu etkin').click({ force: true });
  await expect(page.getByLabel('Devam ediyor durumu etkin')).toBeChecked();

  // Kök neden pasife alınır
  const tasarim = page.getByTestId('root-cause-category-Tasarım');
  await tasarim.getByLabel('Eksik detay kök nedeni etkin').click({ force: true });
  await expect(tasarim.getByLabel('Eksik detay kök nedeni etkin')).not.toBeChecked();

  // Sayfa yenilenince ayarlar kalıcı
  await page.reload();
  await expect(page.getByLabel('Devam ediyor durumu etkin')).toBeChecked();
  await expect(
    page.getByTestId('root-cause-category-Tasarım').getByLabel('Eksik detay kök nedeni etkin'),
  ).not.toBeChecked();
  await page.context().close();
});

test('form tipin alanlarını izler; zorunlu alan eksikse yayımlanmaz', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}/issues`);
  await page.getByRole('button', { name: 'Yeni Issue' }).click();
  const dialog = page.getByRole('dialog', { name: 'Yeni Issue' });
  await dialog.getByLabel('Başlık').fill('Aks 3 sıva eksik');
  await expect(dialog.getByRole('combobox', { name: 'Öncelik' })).toBeVisible();
  await pick(page, 'Issue tipi', 'Eksik iş');
  // Gizli alan kaybolur, tipteki özel alan görünür
  await expect(dialog.getByRole('combobox', { name: 'Öncelik' })).toHaveCount(0);
  await expect(dialog.getByRole('combobox', { name: 'Blok' })).toBeVisible();

  await dialog.getByRole('button', { name: 'Oluştur' }).click();
  await expect(dialog).toContainText('Zorunlu alanlar eksik: Termin, Blok');

  // Pasif kök neden listede yok
  await dialog.getByRole('combobox', { name: 'Kök neden' }).click();
  await expect(page.getByRole('option', { name: 'Eksik detay' })).toHaveCount(0);
  await page.getByRole('option', { name: 'İşçilik hatası', exact: true }).click();
  await dialog.getByLabel('Termin').fill('2027-01-15');
  await pick(page, 'Blok', 'B Blok');
  await dialog.getByRole('button', { name: 'Oluştur' }).click();

  const drawer = page.getByRole('dialog', { name: '#1 Aks 3 sıva eksik' });
  const fields = drawer.getByTestId('issue-fields');
  await expect(fields).toContainText('B Blok');
  await expect(fields).toContainText('Kalite › İşçilik hatası');
  await expect(fields).not.toContainText('Öncelik');

  // Etkinleştirilen durum seçilebilir
  // Liste süzgecinde de "Durum" var: çekmeceyle sınırlanır
  await drawer.getByRole('combobox', { name: 'Durum' }).click();
  await page.getByRole('option', { name: 'Devam ediyor', exact: true }).click();
  await expect(fields).toContainText('Devam ediyor');

  // Düzenlemede özel alan değişir, etkinlikte adıyla görünür
  await drawer.getByRole('button', { name: 'Düzenle' }).click();
  await pick(page, 'Blok', 'A Blok');
  await drawer.getByRole('button', { name: 'Kaydet' }).click();
  await expect(fields).toContainText('A Blok');
  await expect(drawer.getByTestId('issue-activity')).toContainText(
    '"Blok" alanını değiştirdi: B Blok → A Blok',
  );
  await page.context().close();
});
