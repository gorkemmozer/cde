import { expect, test } from '@playwright/test';
import { expectKeycloakLogin, login } from './helpers.js';

test.describe('oturum açma', () => {
  test('oturumsuz ziyaretçi Türkçe Keycloak giriş sayfasına yönlendirilir', async ({ page }) => {
    await page.goto('/');
    await expectKeycloakLogin(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
  });

  test('giriş yap → proje listesini gör', async ({ page }) => {
    await login(page, 'editor');

    await expect(page.getByRole('heading', { name: 'Projeler' })).toBeVisible();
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
    await expect(page.getByRole('heading', { name: 'Projeler' })).toHaveCount(0);
  });

  test('çıkış yapınca oturum kapanır ve tekrar giriş istenir', async ({ page }) => {
    await login(page, 'admin');
    await expect(page.getByTestId('current-user')).toHaveText('Ayşe Yönetici');

    await page.getByRole('button', { name: 'Çıkış yap' }).click();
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
