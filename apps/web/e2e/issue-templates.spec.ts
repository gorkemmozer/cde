import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// Issue şablonları, silme/geri yükleme ve tipe göre görünürlük (dilim 2.6b)
test.describe.configure({ mode: 'serial' });

const code = `E2E-IT-${Date.now().toString(36).toUpperCase()}`;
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
  for (const u of ['editor', 'viewer']) await (await session(browser, u)).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', { name: `E2E Şablon ${code}`, code });
  for (const u of ['editor', 'viewer'])
    await api(admin, 'POST', `/projects/${project.id}/members`, { email: `${u}@cde.local` });
  const members = await api<{ userId: string; username: string }[]>(
    admin,
    'GET',
    `/projects/${project.id}/members`,
  );
  for (const m of members.filter((x) => x.username !== 'admin'))
    await api(admin, 'PUT', `/projects/${project.id}/tools/issues/permissions`, {
      principalType: 'member',
      principalId: m.userId,
      level: 'full',
    });
  await admin.context().close();
});

test.afterAll(async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});

test('yönetici şablon oluşturur ve bir üyenin görebildiği tipleri sınırlar', async ({
  browser,
}) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}/settings`);

  await page.getByRole('button', { name: 'Şablon oluştur' }).click();
  const modal = page.getByRole('dialog', { name: 'Yeni şablon' });
  await modal.getByLabel('Şablon adı').fill('Islak hacim');
  await modal.getByLabel('Başlık').fill('Su yalıtımı eksik');
  // Şablonda durum ve tarih yok
  await expect(modal.getByRole('combobox', { name: 'Issue durumu' })).toHaveCount(0);
  await expect(modal.getByLabel('Termin')).toHaveCount(0);
  await pick(page, 'Issue tipi', 'Eksik iş');
  await pick(page, 'Öncelik', 'Yüksek');
  await modal.getByRole('button', { name: 'Kaydet' }).click();
  await expect(modal).toBeHidden();
  await expect(page.getByTestId('issue-template-Islak hacim')).toContainText('Eksik iş');

  // Görüntüleyici yalnızca Kalite kategorisini görür
  await page.getByRole('button', { name: 'Zeynep Görüntüleyici görünen tipler' }).click();
  const vis = page.getByRole('dialog', { name: /Görünen Issue tipleri/ });
  await vis.getByLabel('Tüm tipler (yeni eklenenler dahil)').uncheck();
  await vis.getByLabel('Kalite kategorisi görünür').check();
  await vis.getByRole('button', { name: 'Kaydet' }).click();
  await expect(vis).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Zeynep Görüntüleyici görünen tipler' }),
  ).toHaveText('3 tip');
  await page.context().close();
});

test('şablondan Issue açılır; oluşturan nedenle siler, yönetici geri yükler', async ({
  browser,
}) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}/issues`);
  await page.getByRole('button', { name: 'Yeni Issue' }).click();
  const dialog = page.getByRole('dialog', { name: 'Yeni Issue' });
  await pick(page, 'Şablon', 'Islak hacim');
  await expect(dialog.getByLabel('Başlık')).toHaveValue('Su yalıtımı eksik');
  await expect(dialog.getByRole('combobox', { name: 'Öncelik' })).toHaveValue('Yüksek');
  await dialog.getByRole('button', { name: 'Oluştur' }).click();

  const drawer = page.getByRole('dialog', { name: '#1 Su yalıtımı eksik' });
  await expect(drawer.getByTestId('issue-fields')).toContainText('Kalite › Eksik iş');
  await drawer.getByRole('button', { name: 'Sil', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Issue silinsin mi?' });
  await confirm.getByLabel('Silme nedeni (isteğe bağlı)').fill('Mükerrer kayıt');
  await confirm.getByRole('button', { name: 'Sil', exact: true }).click();
  await expect(drawer.getByTestId('issue-deleted')).toBeVisible();
  await expect(drawer.getByTestId('issue-activity')).toContainText('sildi: Mükerrer kayıt');
  // Oluşturan geri yükleyemez
  await expect(drawer.getByRole('button', { name: 'Geri yükle' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('issue-1')).toHaveCount(0);
  await page.getByLabel('Silinenler').check();
  await expect(page.getByTestId('issue-1')).toBeVisible();
  await page.context().close();

  const admin = await session(browser, 'admin');
  await admin.goto(`/projects/${project.id}/issues`);
  await admin.getByLabel('Silinenler').check();
  await admin.getByTestId('issue-1').click();
  const d = admin.getByRole('dialog', { name: '#1 Su yalıtımı eksik' });
  await d.getByRole('button', { name: 'Geri yükle' }).click();
  await expect(d.getByTestId('issue-deleted')).toHaveCount(0);
  await expect(d.getByTestId('issue-activity')).toContainText('geri yükledi');
  await admin.context().close();
});

test('tipi görünmeyen Issue listede yok; yeni Issue yalnızca görünen tiplerle', async ({
  browser,
}) => {
  const admin = await session(browser, 'admin');
  const config = await api<{
    categories: { name: string; types: { id: string; name: string }[] }[];
  }>(admin, 'GET', `/projects/${project.id}/issue-config`);
  const design = config.categories.find((c) => c.name === 'Tasarım')?.types[0]?.id;
  await api(admin, 'POST', `/projects/${project.id}/issues`, {
    title: 'Tasarım çakışması',
    typeId: design,
  });
  await admin.context().close();

  const page = await session(browser, 'viewer');
  await page.goto(`/projects/${project.id}/issues`);
  await expect(page.getByTestId('issue-1')).toBeVisible();
  await expect(page.getByText('Tasarım çakışması')).toHaveCount(0);
  await page.getByRole('button', { name: 'Yeni Issue' }).click();
  await page.getByRole('combobox', { name: 'Issue tipi' }).click();
  await expect(page.getByRole('option', { name: 'Eksik iş' })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Tasarım hatası' })).toHaveCount(0);
  await page.context().close();
});
