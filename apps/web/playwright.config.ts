import { defineConfig, devices } from '@playwright/test';

// Uçtan uca testler gerçek altyapı ister: `pnpm infra:up && pnpm db:deploy`.
// API ve web sunucularını Playwright başlatır (çalışıyorsa yeniden kullanır).
const isCI = !!process.env.CI;
// E2E_EXTERNAL=1: hedef yığın zaten çalışıyor (ör. üretim compose'u, E2E_BASE_URL=https://…);
// sunucular başlatılmaz. İç CA'lı test sertifikası için E2E_IGNORE_HTTPS_ERRORS=1.
const external = !!process.env.E2E_EXTERNAL;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  // CI'da API + worker + web + yazılım WebGL aynı makinede: tek işçi, daha uzun bekleme
  ...(isCI ? { workers: 1 } : {}),
  expect: { timeout: isCI ? 10_000 : 5_000 },
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    locale: 'tr-TR',
    ignoreHTTPSErrors: !!process.env.E2E_IGNORE_HTTPS_ERRORS,
    trace: isCI ? 'retain-on-failure' : 'off',
    // Chromium, UTF-8 yerel ayarı olmadan Content-Disposition filename* (Türkçe dosya adı)
    // çözemez ve adı "download" yapar; LANG boş ortamlarda (bulut konteyneri) gerekli.
    launchOptions: {
      env: { ...process.env, LANG: 'C.UTF-8' },
      // GPU olmayan ortamda (CI, bulut) WebGL için yazılım çizimi
      args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
    },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: external
    ? []
    : [
        {
          command: 'pnpm --dir ../api dev',
          // 503 (altyapı kapalı) kabul edilmez; önce `pnpm infra:up`.
          url: 'http://localhost:3000/health',
          reuseExistingServer: !isCI,
          timeout: 60_000,
        },
        {
          // Dönüştürme worker'ı (HTTP yok; hazır olduğunu log satırından anlar)
          command: 'pnpm --dir ../worker dev',
          wait: { stdout: /kuyruğu dinleniyor/ },
          reuseExistingServer: !isCI,
          timeout: 60_000,
        },
        {
          command: 'pnpm dev',
          url: 'http://localhost:5173',
          reuseExistingServer: !isCI,
          timeout: 60_000,
        },
      ],
});
