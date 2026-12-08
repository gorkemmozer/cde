import { expect, type Page } from '@playwright/test';

// Üretim yığınına karşı (E2E_EXTERNAL) parola politikası daha uzun parola ister
export const PASSWORD = process.env.E2E_PASSWORD ?? 'Test1234!';

/** Keycloak giriş formunda olunduğunu doğrular. */
export async function expectKeycloakLogin(page: Page) {
  await expect(page).toHaveURL(/\/realms\/cde\/(protocol\/openid-connect\/auth|login-actions)/);
  await expect(page.locator('#kc-login')).toBeVisible();
}

export async function login(page: Page, username: string, password = PASSWORD) {
  await page.goto('/');
  await expectKeycloakLogin(page);
  await page.fill('#username', username);
  await page.fill('#password', password);
  await page.click('#kc-login');
}

/** Giriş yapılmış sayfanın access token'ı (oidc-client-ts sessionStorage). */
export async function accessToken(page: Page): Promise<string> {
  return page.evaluate(() => {
    const key = Object.keys(sessionStorage).find((k) => k.startsWith('oidc.user:'));
    if (!key) throw new Error('Oturum bulunamadı');
    return (JSON.parse(sessionStorage.getItem(key) ?? '{}') as { access_token: string })
      .access_token;
  });
}

/** Test hazırlığı için API'yi oturumdaki kullanıcı adına doğrudan çağırır. */
export async function api<T = unknown>(
  page: Page,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  data?: object,
): Promise<T> {
  const res = await page.request.fetch(`/api${path}`, {
    method,
    headers: { authorization: `Bearer ${await accessToken(page)}` },
    ...(data ? { data } : {}),
  });
  if (!res.ok()) throw new Error(`${method} ${path} → ${res.status()} ${await res.text()}`);
  return (res.status() === 204 ? undefined : await res.json()) as T;
}

/** Kenar çubuğundaki modül bağlantısı (APC kabuğu, ADR 0031) */
export function sidebarLink(page: Page, name: string) {
  return page
    .getByRole('complementary', { name: 'Sidebar' })
    .getByRole('link', { name, exact: true });
}

/** Dosyalar sayfasındaki klasör eylemleri menüsü ("Deleted items", "Attributes", "Permissions") */
export async function folderAction(page: Page, item: string) {
  await page.getByRole('button', { name: 'Folder actions' }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

/** Dosya inspector'ını açıp bölümüne geçer ("Details", "Versions", "Activity") */
export async function openFile(page: Page, name: string, section?: string) {
  await page.getByRole('button', { name: `Open ${name}` }).click();
  const inspector = page.getByTestId('inspector');
  if (section) await inspector.getByRole('radio', { name: section }).click();
  return inspector;
}
