import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// Sürüm karşılaştırma (dilim 2.9): üst üste (A mavi, B kırmızı, ortak koyu), hizalama, katmanlar,
// yan yana. Tuval pikselleri sayılır (görüntüleyici kancası gerekmez).
test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);
/** Ağır pafta yavaş ortamda (CI üretim işi) her değişiklikte saniyelerce çizilir */
const POLL = { timeout: 30_000 };

const sample = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../../../samples/${name}`, import.meta.url)));
const S108 = sample('561-MHT-STR-DW-HMB-XXXXX-XXX-L04-S108.pdf');
const REV_A = sample('revizyon-A.pdf');
const REV_B = sample('revizyon-B.pdf');
let project: { id: string };
/** Belge adı → sürüm kimlikleri (yükleme sırasıyla) */
const versions: Record<string, string[]> = {};

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (
    await browser.newContext({ viewport: { width: 1400, height: 900 } })
  ).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

/** Tuvaldeki mavi, kırmızı ve mürekkep (koyu) piksel sayıları; `half` yan yana görünüm için */
async function pixels(page: Page, half?: 'left' | 'right') {
  return page.evaluate((side) => {
    const c = document.querySelector<HTMLCanvasElement>('[data-testid="compare-canvas"]');
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return { blue: 0, red: 0, ink: 0 };
    const x0 = side === 'right' ? Math.floor(c.width / 2) + 2 : 0;
    const x1 = side === 'left' ? Math.floor(c.width / 2) - 2 : c.width;
    const d = ctx.getImageData(x0, 0, x1 - x0, c.height).data;
    let blue = 0;
    let red = 0;
    let ink = 0;
    for (let i = 0; i < d.length; i += 4) {
      const [r, g, b] = [d[i] ?? 0, d[i + 1] ?? 0, d[i + 2] ?? 0];
      if (b > 180 && r < 90 && g < 90) blue++;
      else if (r > 180 && b < 90 && g < 90) red++;
      else if (r < 60 && g < 60 && b < 60) ink++;
    }
    return { blue, red, ink };
  }, half);
}

test.beforeAll(async ({ browser }) => {
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: 'E2E Karşılaştırma',
    code: `E2E-CM-${Date.now().toString(36).toUpperCase()}`,
  });
  await admin.goto(`/projects/${project.id}`);
  // A-101: iki özdeş sürüm (S108); R-1: sentetik revizyon A → B
  const uploads: [string, Buffer][] = [
    ['A-101.pdf', S108],
    ['A-101.pdf', S108],
    ['R-1.pdf', REV_A],
    ['R-1.pdf', REV_B],
  ];
  for (const [name, buffer] of uploads) {
    await admin
      .getByTestId('file-input')
      .setInputFiles({ name, mimeType: 'application/pdf', buffer });
    // Aynı adlı yüklemeler listede birikir: sonuncusu beklenir
    await expect(admin.getByTestId(`upload-${name}`).last()).toHaveAttribute(
      'data-status',
      'done',
      { timeout: 60_000 },
    );
    const root = await api<{ rootFolderId: string }>(admin, 'GET', `/projects/${project.id}`);
    const contents = await api<{ documents: { name: string; latestVersion: { id: string } }[] }>(
      admin,
      'GET',
      `/folders/${root.rootFolderId}`,
    );
    const id = contents.documents.find((d) => d.name === name)?.latestVersion.id ?? '';
    versions[name] = [...(versions[name] ?? []), id];
  }
  expect(new Set([...(versions['A-101.pdf'] ?? []), ...(versions['R-1.pdf'] ?? [])]).size).toBe(4);
  await admin.context().close();
});

test.afterAll(async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});

test('aynı pafta koyu çıkar; B kaydırılınca çizgiler renklenir, sıfırlanınca yine koyu', async ({
  browser,
}) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}/pdf/${versions['A-101.pdf']?.[1]}`);
  await page.getByRole('button', { name: 'Compare versions' }).click();
  await expect(page.getByTestId('compare-status')).toHaveText('Ready', { timeout: 30_000 });
  // Varsayılan B: bir önceki sürüm (v1, aynı içerik)
  await expect(page.getByRole('combobox', { name: 'Version of B' })).toHaveValue('v1');
  await expect.poll(async () => (await pixels(page)).ink, POLL).toBeGreaterThan(2000);
  const same = await pixels(page);
  expect(same.blue + same.red).toBeLessThan(50);

  await page.getByRole('button', { name: 'Align' }).click();
  const box = await page.getByTestId('compare-view').boundingBox();
  if (!box) throw new Error('karşılaştırma alanı yok');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  // Yalnızca yatay: kaydırmanın her ekseni ayrı kalıcı olmalı (bırakınca yeniden çizilir)
  await page.mouse.move(cx + 15, cy, { steps: 2 });
  // Sürükleme sürerken yeniden çizim (boyut değişimi) kaydırmayı kaybettirmemeli: yavaş ortamda
  // "Hizala" ipucu satırının tetiklediği çizim böyle denk geliyordu (§5.33)
  await page.setViewportSize({ width: 1380, height: 900 });
  await page.waitForTimeout(800);
  await page.mouse.move(cx + 25, cy, { steps: 2 });
  await page.mouse.up();
  await expect.poll(async () => (await pixels(page)).red, POLL).toBeGreaterThan(500);
  expect((await pixels(page)).blue).toBeGreaterThan(500);
  await page.getByRole('button', { name: 'Reset alignment' }).click();
  await expect
    .poll(async () => {
      const p = await pixels(page);
      return p.blue + p.red;
    }, POLL)
    .toBeLessThan(50);
  await page.context().close();
});

test('revizyonlar arasındaki farklar renkli; katmanlar, renkler, yan yana ve başka PDF', async ({
  browser,
}) => {
  const page = await session(browser, 'admin');
  const [revA, revB] = versions['R-1.pdf'] ?? [];
  await page.goto(`/projects/${project.id}/compare/${revB}`);
  await expect(page.getByTestId('compare-status')).toHaveText('Ready', { timeout: 30_000 });
  await expect(page.getByRole('combobox', { name: 'Version of B' })).toHaveValue('v1');
  // A = REV B (yeni), B = REV A (eski): yalnız yenide olan mavi, yalnız eskide olan kırmızı
  await expect.poll(async () => (await pixels(page)).red, POLL).toBeGreaterThan(500);
  expect((await pixels(page)).blue).toBeGreaterThan(500);

  // B gizlenince kırmızı kalmaz; renkler kapanınca (siyah-beyaz) mavi de kalmaz
  await page.getByLabel('B visible').uncheck();
  await expect.poll(async () => (await pixels(page)).red, POLL).toBeLessThan(50);
  expect((await pixels(page)).blue).toBeGreaterThan(500);
  await page.getByLabel('B visible').check();
  await page.getByRole('switch', { name: 'Colours' }).uncheck();
  await expect.poll(async () => (await pixels(page)).blue, POLL).toBeLessThan(50);
  expect((await pixels(page)).ink).toBeGreaterThan(2000);

  // Yan yana: iki yarıda da pafta var, renk yok
  await page.getByText('Side by side', { exact: true }).click();
  await expect.poll(async () => (await pixels(page, 'right')).ink, POLL).toBeGreaterThan(1000);
  const left = await pixels(page, 'left');
  expect(left.ink).toBeGreaterThan(1000);
  expect(left.blue + left.red).toBe(0);

  // Başka PDF: B projedeki başka dosya olur (adreste b)
  await page.getByRole('combobox', { name: 'Another PDF' }).fill('A-101');
  await page.getByRole('option', { name: 'A-101.pdf v2', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`b=${versions['A-101.pdf']?.[1]}`));
  await expect(page.getByTestId('compare-status')).toHaveText('Ready', { timeout: 30_000 });
  await expect(page.getByRole('combobox', { name: 'Version of B' })).toHaveValue('A-101.pdf v2');
  expect(revA).toBeTruthy();
  await page.context().close();
});
