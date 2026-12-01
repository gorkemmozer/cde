import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

test.describe.configure({ mode: 'serial' });

const sample = (name: string) =>
  fileURLToPath(new URL(`../../../samples/${name}`, import.meta.url));
const IFC = sample('BULGARYBAR_2026-07-10.ifc');
const PDF = sample('561-MHT-STR-DW-HMB-XXXXX-XXX-L04-S108.pdf');
const PDF_NAME = '561-MHT-STR-DW-HMB-XXXXX-XXX-L04-S108.pdf';

let project: { id: string; rootFolderId: string };

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

const openProject = (page: Page) => page.goto(`/projects/${project.id}`);
const upload = (page: Page, files: Parameters<Page['setInputFiles']>[1]) =>
  page.getByTestId('file-input').setInputFiles(files);

test('hazırlık: admin proje açar, editor ve viewer eklenir', async ({ browser }) => {
  for (const u of ['editor', 'viewer']) await (await session(browser, u)).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: 'E2E Yükleme',
    code: `E2E-UP-${Date.now().toString(36).toUpperCase()}`,
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'editor@cde.local',
    rootLevel: 'edit',
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'viewer@cde.local',
    rootLevel: 'download',
  });
  await admin.context().close();
});

test('editor IFC ve PDF yükler; IFC worker ile görüntülemeye hazır olur, PDF türevsiz', async ({
  browser,
}) => {
  const page = await session(browser, 'editor');
  await openProject(page);
  await expect(page.getByText('Dosyaları buraya sürükleyip bırakabilirsiniz')).toBeVisible();

  await upload(page, [IFC, PDF]);
  await expect(page.getByTestId('upload-BULGARYBAR_2026-07-10.ifc')).toHaveAttribute(
    'data-status',
    'done',
  );
  await expect(page.getByTestId(`upload-${PDF_NAME}`)).toHaveAttribute('data-status', 'done');

  const ifcRow = page.getByTestId('doc-BULGARYBAR_2026-07-10.ifc');
  await expect(ifcRow).toContainText('v1');
  // Worker dönüştürür; liste dönüştürme sürerken kendini yeniler, hazır olunca "Görüntüle" çıkar
  test.setTimeout(90_000);
  await expect(
    ifcRow.getByRole('link', { name: 'BULGARYBAR_2026-07-10.ifc görüntüle' }),
  ).toBeVisible({
    timeout: 60_000,
  });
  await expect(ifcRow).toContainText('Mehmet Düzenleyici');
  const pdfRow = page.getByTestId(`doc-${PDF_NAME}`);
  await expect(pdfRow).toContainText('841 KB');
  await expect(pdfRow).not.toContainText('Dönüştürme');
  await page.context().close();
});

test('aynı dosya tekrar yüklenince yeni sürüm olur; eski sürüm indirilebilir', async ({
  browser,
}) => {
  const page = await session(browser, 'editor');
  await openProject(page);
  await upload(page, IFC);
  const item = page.getByTestId('upload-BULGARYBAR_2026-07-10.ifc');
  await expect(item).toHaveAttribute('data-status', 'done');
  await expect(item).toContainText('yeni sürüm');
  await expect(page.getByTestId('doc-BULGARYBAR_2026-07-10.ifc')).toContainText('v2');

  await page.getByRole('button', { name: 'BULGARYBAR_2026-07-10.ifc sürüm geçmişi' }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByTestId('version-2')).toContainText('güncel');
  await expect(drawer.getByTestId('version-1')).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    drawer.getByRole('button', { name: 'v1 indir' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('BULGARYBAR_2026-07-10.ifc');
  expect(statSync(await download.path()).size).toBe(statSync(IFC).size);
  await page.context().close();
});

test('Türkçe adlı dosya aynı adla iner; sürükle-bırak ile yüklenir', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await openProject(page);
  // Sürükle-bırak: tarayıcıda DataTransfer ile gerçek drop olayı
  const drop = await page.evaluateHandle(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['%PDF-1.7 zemin'], 'Zemin Kat Planı.pdf', { type: 'application/pdf' }));
    return dt;
  });
  const zone = page.getByText('📄 BULGARYBAR_2026-07-10.ifc').locator('xpath=ancestor::table/..');
  await zone.dispatchEvent('dragover', { dataTransfer: drop });
  await expect(page.getByText('Yüklemek için dosyaları bırakın')).toBeVisible();
  await zone.dispatchEvent('drop', { dataTransfer: drop });
  await expect(page.getByTestId('upload-Zemin Kat Planı.pdf')).toHaveAttribute(
    'data-status',
    'done',
  );

  await page.getByRole('button', { name: 'Zemin Kat Planı.pdf sürüm geçmişi' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'v1 indir' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('Zemin Kat Planı.pdf');
  expect(readFileSync(await download.path(), 'utf8')).toBe('%PDF-1.7 zemin');
  await page.context().close();
});

test('yükleme iptal edilebilir; doküman oluşmaz', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await openProject(page);
  // S3'e giden parçaları geciktir ki iptal etmeye zaman olsun
  await page.route(/:8333\/cde-files\//, async (route) => {
    await new Promise((r) => setTimeout(r, 5000));
    await route.continue().catch(() => undefined);
  });
  await upload(page, {
    name: 'iptal-edilecek.ifc',
    mimeType: 'application/octet-stream',
    buffer: Buffer.alloc(1024 * 1024, 1),
  });
  await page.getByRole('button', { name: 'iptal-edilecek.ifc yüklemesini iptal et' }).click();
  await expect(page.getByTestId('upload-iptal-edilecek.ifc')).toHaveAttribute(
    'data-status',
    'canceled',
  );
  await page.unroute(/:8333\/cde-files\//);
  await page.reload();
  await expect(page.getByTestId('doc-BULGARYBAR_2026-07-10.ifc')).toBeVisible();
  await expect(page.getByTestId('doc-iptal-edilecek.ifc')).toHaveCount(0);
  await page.context().close();
});

test('viewer yükleyemez ama indirebilir', async ({ browser }) => {
  const page = await session(browser, 'viewer');
  await openProject(page);
  await expect(page.getByTestId(`doc-${PDF_NAME}`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dosya yükle' })).toHaveCount(0);
  await expect(page.getByText('sürükleyip bırakabilirsiniz')).toHaveCount(0);

  await page.getByRole('button', { name: `${PDF_NAME} sürüm geçmişi` }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'v1 indir' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(PDF_NAME);
  await page.context().close();
});

test('"Yalnızca görüntüle" seviyesinde dosya görünür ama indirme düğmesi yok', async ({
  browser,
}) => {
  // Klasör yetkileri paneli 1.7b'de; şimdilik üye "Yalnızca görüntüle" ile yeniden eklenir
  const admin = await session(browser, 'admin');
  const me = await api<{ id: string }>(admin, 'GET', '/me');
  const members = await api<{ userId: string; username: string }[]>(
    admin,
    'GET',
    `/projects/${project.id}/members`,
  );
  const viewerId = members.find((m) => m.username === 'viewer')?.userId;
  expect(viewerId).toBeDefined();
  expect(viewerId).not.toBe(me.id);
  await api(admin, 'DELETE', `/projects/${project.id}/members/${viewerId}`);
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'viewer@cde.local',
    rootLevel: 'view',
  });
  await admin.context().close();

  const page = await session(browser, 'viewer');
  await openProject(page);
  await page.getByRole('button', { name: `${PDF_NAME} sürüm geçmişi` }).click();
  await expect(page.getByRole('dialog').getByText('v1', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'v1 indir' })).toHaveCount(0);
  await page.context().close();
});

test('temizlik: proje arşivlenir', async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});
