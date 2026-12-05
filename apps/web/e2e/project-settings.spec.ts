import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// Proje bilgileri ve görsel (dilim 2.11b, ADR 0027)
test.describe.configure({ mode: 'serial' });

const RUN = Date.now().toString(36).toUpperCase();
let project: { id: string; code: string };
/** 1×1 PNG */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

test.beforeAll(async ({ browser }) => {
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: `E2E Ayarlar ${RUN}`,
    code: `E2E-PS-${RUN}`,
  });
  await admin.context().close();
});

test('yönetici proje bilgilerini, görseli ve e-posta anahtarını değiştirir', async ({
  browser,
}) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}/settings`);
  const form = page.getByLabel('Proje bilgileri');
  await form.getByRole('combobox', { name: 'Proje türü' }).click();
  await page.getByRole('option', { name: 'Otel ve konaklama', exact: true }).click();
  await form.getByLabel('Şehir').fill('Bodrum');
  await form.getByLabel('Başlangıç tarihi').fill('2026-01-15');
  await form.getByLabel('Bitiş tarihi').fill('2025-01-01');
  await expect(form.getByText('Bitiş başlangıçtan önce olamaz')).toBeVisible();
  await expect(form.getByRole('button', { name: 'Proje bilgilerini kaydet' })).toBeDisabled();
  await form.getByLabel('Bitiş tarihi').fill('2027-06-30');
  await form.getByRole('button', { name: 'Proje bilgilerini kaydet' }).click();
  await expect(form.getByRole('button', { name: 'Proje bilgilerini kaydet' })).toBeDisabled();

  await page.reload();
  await expect(page.getByLabel('Proje bilgileri').getByLabel('Şehir')).toHaveValue('Bodrum');
  const saved = await api<Record<string, unknown>>(page, 'GET', `/projects/${project.id}`);
  expect(saved).toMatchObject({
    type: 'hospitality',
    startDate: '2026-01-15',
    endDate: '2027-06-30',
    address: { city: 'Bodrum' },
  });

  // Görsel: başlıkta görünür
  await page.locator('input[type="file"][accept*="image/png"]').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  const avatar = page.getByRole('img', { name: `${saved.name} görseli` }).first();
  await expect(avatar).toHaveAttribute('src', /\.png|image|X-Amz/);
  await expect(page.getByRole('button', { name: 'Görseli kaldır' })).toBeVisible();

  await page.getByRole('switch', { name: 'Bu projede e-posta bildirimleri' }).click();
  await expect
    .poll(
      async () =>
        (await api<{ emailNotifications: boolean }>(page, 'GET', `/projects/${project.id}`))
          .emailNotifications,
    )
    .toBe(false);
  await page.context().close();
});
