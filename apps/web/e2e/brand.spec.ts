import { expect, test } from '@playwright/test';
import { login } from './helpers.js';

// Ahen Project Center: sekme adı, favicon ve web manifest'i (ADR 0031, Brand grubu)
test('sekme adı, favicon ve manifest sunulur', async ({ page }) => {
  await login(page, 'viewer');
  await expect(page.getByTestId('current-user')).toBeVisible();
  await expect(page).toHaveTitle('Ahen Project Center');
  await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute(
    'href',
    '/apc-mark.svg',
  );
  const manifest = await page.request.get('/manifest.webmanifest');
  expect(manifest.ok()).toBe(true);
  const m = (await manifest.json()) as { name: string; short_name: string; icons: unknown[] };
  expect(m).toMatchObject({ name: 'Ahen Project Center', short_name: 'APC' });
  expect(m.icons).toHaveLength(3);
  for (const icon of [
    '/apc-mark.svg',
    '/apc-icon-32.png',
    '/apc-icon-180.png',
    '/apc-icon-512.png',
  ]) {
    const res = await page.request.get(icon);
    expect(res.ok(), icon).toBe(true);
    expect(res.headers()['content-type']).toMatch(/^image\//);
  }
});
