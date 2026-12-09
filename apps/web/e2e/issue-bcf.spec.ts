import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// BCF (dilim 2.7): B projesindeki Issue BCF olarak dışa aktarılır, A projesindeki aynı modele
// görüntüleyicide içe aktarılır (seçili eleman modelde bulunur), tekrar alınca güncellenir.
test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);

const IFC = fileURLToPath(new URL('../../../samples/BULGARYBAR_2026-07-10.ifc', import.meta.url));
const NAME = 'BULGARYBAR_2026-07-10.ifc';
/** Örnek modeldeki bir kirişin IFC GUID'i (roadmap §5.32) */
const BEAM = '0HjntPLoH2bhHmY2o29xU$';
const suffix = Date.now().toString(36).toUpperCase();
let a: { id: string };
let b: { id: string };
let bcfPath = '';

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (
    await browser.newContext({ viewport: { width: 1400, height: 800 } })
  ).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

async function uploadModel(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await page.getByTestId('file-input').setInputFiles(IFC);
  await expect(page.getByTestId(`upload-${NAME}`)).toHaveAttribute('data-status', 'done', {
    timeout: 60_000,
  });
}

async function openViewer(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  const open = page.getByRole('link', { name: `View ${NAME}` });
  await expect(open).toBeVisible({ timeout: 90_000 });
  await open.click();
  await expect(page.getByTestId('viewer-status')).toHaveText('Model loaded', { timeout: 90_000 });
}

test.beforeAll(async ({ browser }) => {
  const admin = await session(browser, 'admin');
  a = await api(admin, 'POST', '/projects', { name: 'E2E BCF A', code: `E2E-BA-${suffix}` });
  b = await api(admin, 'POST', '/projects', { name: 'E2E BCF B', code: `E2E-BB-${suffix}` });
  for (const p of [a, b]) await uploadModel(admin, p.id);
  await admin.context().close();
});

test.afterAll(async ({ browser }) => {
  const admin = await session(browser, 'admin');
  for (const p of [a, b]) await api(admin, 'DELETE', `/projects/${p.id}`);
  await admin.context().close();
});

test('modele yerleşik Issue BCF 2.1 olarak dışa aktarılır', async ({ browser }) => {
  const page = await session(browser, 'admin');
  const files = await api<{ documents: { name: string; latestVersion: { id: string } }[] }>(
    page,
    'GET',
    `/folders/${(await api<{ rootFolderId: string }>(page, 'GET', `/projects/${b.id}`)).rootFolderId}`,
  );
  const versionId = files.documents.find((f) => f.name === NAME)?.latestVersion.id;
  const config = await api<{ categories: { types: { id: string }[] }[] }>(
    page,
    'GET',
    `/projects/${b.id}/issue-config`,
  );
  await api(page, 'POST', `/projects/${b.id}/issues`, {
    title: 'Kiriş bağlantı plakası',
    typeId: config.categories[0]?.types[0]?.id,
    priority: 'high',
    placement: {
      kind: 'model',
      versionId,
      point: { x: 0, y: 0, z: 0 },
      camera: { position: { x: 20, y: 15, z: 20 }, target: { x: 0, y: 0, z: 0 } },
      guid: BEAM,
    },
  });

  await page.goto(`/projects/${b.id}/issues`);
  await page.getByLabel('Select #1').check();
  await page.getByRole('button', { name: 'Export (1)' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export issues' });
  await dialog.getByText('BCF', { exact: true }).click();
  await expect(dialog.getByText('BCF 2.1 (Revit, Forma)')).toBeVisible();
  await dialog.getByLabel('Report title').fill('Koordinasyon');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Download report' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('Koordinasyon.bcf');
  // İndirme bağlam kapanınca silinir: testler arası geçici dizinde tutulur
  bcfPath = join(tmpdir(), `e2e-${suffix}.bcf`);
  await download.saveAs(bcfPath);
  await page.context().close();
});

test('görüntüleyicide içe aktarılır: elemana yerleşir; tekrar alınca güncellenir', async ({
  browser,
}) => {
  const page = await session(browser, 'admin');
  await openViewer(page, a.id);

  const importOnce = async () => {
    await page.getByRole('button', { name: 'Import BCF' }).click();
    const dialog = page.getByRole('dialog', { name: "BCF'den içe aktar" });
    await dialog.locator('input[type="file"]').setInputFiles(bcfPath);
    const row = dialog.getByTestId('bcf-topic-Kiriş bağlantı plakası');
    await expect(row).toBeVisible({ timeout: 30_000 });
    return { dialog, row };
  };

  const first = await importOnce();
  // Seçili eleman (GUID) bu modelde bulundu
  await expect(first.row).toContainText('Elemana');
  await expect(first.row).toContainText('Yeni');
  await page.getByRole('combobox', { name: 'BCF Issue tipi' }).click();
  await page.getByRole('option', { name: 'Eksik iş', exact: true }).click();
  await first.dialog.getByRole('button', { name: 'İçe aktar (1)' }).click();
  await expect(first.dialog.getByTestId('bcf-result')).toContainText(
    '1 Issue oluşturuldu, 0 güncellendi.',
  );
  await first.dialog.getByRole('button', { name: 'Kapat' }).click();

  // Pin modelde; Issue yerleşimi bu sürüm ve elemanla
  const pin = page.getByRole('button', { name: 'Issue #1: Kiriş bağlantı plakası' });
  await expect(pin).toBeVisible();
  await pin.click();
  const drawer = page.getByRole('region', { name: 'Issue #1' });
  await expect(drawer.getByTestId('issue-placement')).toContainText(`${NAME} · v1 · model`);
  await expect(drawer.getByTestId('issue-fields')).toContainText('High');
  await drawer.getByRole('radio', { name: /Activity/ }).click();
  await expect(drawer.getByTestId('issue-activity')).toContainText(
    'imported the issue from a BCF file',
  );
  await page.keyboard.press('Escape');

  const second = await importOnce();
  await expect(second.row).toContainText('#1 güncellenir');
  await second.dialog.getByRole('button', { name: 'İçe aktar (1)' }).click();
  await expect(second.dialog.getByTestId('bcf-result')).toContainText(
    '0 Issue oluşturuldu, 1 güncellendi.',
  );
  await page.context().close();
});
