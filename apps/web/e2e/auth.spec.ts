import { expect, test } from '@playwright/test';
import { expectKeycloakLogin, login } from './helpers.js';

test.describe('oturum açma', () => {
  test('oturumsuz ziyaretçi APC temalı İngilizce Keycloak giriş sayfasına yönlendirilir', async ({
    page,
  }) => {
    await page.goto('/');
    await expectKeycloakLogin(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('Sign in — APC');
    await expect(
      page.getByRole('heading', { name: 'Sign in to Ahen Project Center' }),
    ).toBeVisible();
    await expect(page.getByRole('img', { name: 'Ahen Maden' })).toBeVisible();
    await expect(page.getByLabel('Username or email')).toBeVisible();
    // Kendi kendine kayıt yok; erişimi yönetici verir
    await expect(page.getByText('No account? Ask your project administrator.')).toBeVisible();
    await expect(page.getByText(/Access is limited to authorised staff/)).toBeVisible();
  });

  test('giriş yap → proje listesini gör', async ({ page }) => {
    await login(page, 'editor');

    await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
    // Ad /me uç noktasından gelir: token API'de doğrulanıp kullanıcı kaydı oluşturulmuştur.
    await expect(page.getByTestId('current-user')).toHaveText('Mehmet Düzenleyici');
    // Giriş dönüş parametreleri adres çubuğunda kalmaz.
    await expect(page).toHaveURL('/');
  });

  test('sayfa yenilenince oturum korunur', async ({ page }) => {
    await login(page, 'viewer');
    await expect(page.getByTestId('current-user')).toHaveText('Zeynep Görüntüleyici');

    await page.reload();
    await expect(page.getByTestId('current-user')).toHaveText('Zeynep Görüntüleyici');
    await expect(page.locator('#kc-login')).toHaveCount(0);
  });

  test('yanlış parola ile giriş yapılamaz', async ({ page }) => {
    await login(page, 'editor', 'yanlis-parola');
    await expectKeycloakLogin(page);
    await expect(page.locator('#username')).toHaveAttribute('aria-invalid', 'true');
    // Tek ileti: kullanıcı adının mı parolanın mı yanlış olduğu söylenmez
    await expect(page.getByRole('alert')).toHaveText('Username or password is incorrect.');
    await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toHaveCount(0);
  });

  test('çıkış yapınca oturum kapanır ve tekrar giriş istenir', async ({ page }) => {
    await login(page, 'admin');
    await expect(page.getByTestId('current-user')).toHaveText('Ayşe Yönetici');

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expectKeycloakLogin(page);

    // Keycloak SSO oturumu da kapanmış olmalı: uygulamaya dönünce sessiz giriş olmaz.
    await page.goto('/');
    await expectKeycloakLogin(page);
  });

  test('API token olmadan veri vermez', async ({ request }) => {
    const res = await request.get('/api/me');
    expect(res.status()).toBe(401);
  });
});
