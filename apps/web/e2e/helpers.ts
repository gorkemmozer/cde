import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'Test1234!';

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
