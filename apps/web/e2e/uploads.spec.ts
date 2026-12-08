import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login, openFile } from './helpers.js';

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
  await expect(page.getByText('Drag files here or use Upload files.')).toBeVisible();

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
  await expect(ifcRow.getByRole('link', { name: 'View BULGARYBAR_2026-07-10.ifc' })).toBeVisible({
    timeout: 60_000,
  });
  await expect(ifcRow).toContainText('Mehmet Düzenleyici');
  const pdfRow = page.getByTestId(`doc-${PDF_NAME}`);
  await expect(pdfRow).toContainText('841 KB');
  await expect(pdfRow).not.toContainText('Convert');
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
  await expect(item).toContainText('new version');
  await expect(page.getByTestId('doc-BULGARYBAR_2026-07-10.ifc')).toContainText('v2');

  const drawer = await openFile(page, 'BULGARYBAR_2026-07-10.ifc', 'Versions');
  await expect(drawer.getByTestId('version-2')).toContainText('Current');
  await expect(drawer.getByTestId('version-1')).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    drawer.getByRole('button', { name: 'Download v1' }).click(),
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
  const zone = page.getByRole('table', { name: 'Folder contents' }).locator('xpath=..');
  await zone.dispatchEvent('dragover', { dataTransfer: drop });
  await expect(page.getByText('Drop files to upload')).toBeVisible();
  await zone.dispatchEvent('drop', { dataTransfer: drop });
  await expect(page.getByTestId('upload-Zemin Kat Planı.pdf')).toHaveAttribute(
    'data-status',
    'done',
  );

  const versions = await openFile(page, 'Zemin Kat Planı.pdf', 'Versions');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    versions.getByRole('button', { name: 'Download v1' }).click(),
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
  await page.getByRole('button', { name: 'Cancel upload of iptal-edilecek.ifc' }).click();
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
  await expect(page.getByRole('button', { name: 'Upload files' })).toHaveCount(0);
  await expect(page.getByText('Drag files here')).toHaveCount(0);

  await openFile(page, PDF_NAME, 'Versions');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download v1' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(PDF_NAME);
  await page.context().close();
});

test('"Yalnızca görüntüle" seviyesinde dosya görünür ama indirme düğmesi yok', async ({
  browser,
}) => {
  // Kökteki kişisel yetki "Yalnızca görüntüle"ye çekilir (klasör yetkileri API'si, 1.7b)
  const admin = await session(browser, 'admin');
  const members = await api<{ userId: string; username: string }[]>(
    admin,
    'GET',
    `/projects/${project.id}/members`,
  );
  const viewerId = members.find((m) => m.username === 'viewer')?.userId;
  expect(viewerId).toBeDefined();
  await api(admin, 'PUT', `/folders/${project.rootFolderId}/permissions`, {
    principalType: 'member',
    principalId: viewerId,
    level: 'view',
  });
  await admin.context().close();

  const page = await session(browser, 'viewer');
  await openProject(page);
  const versions = await openFile(page, PDF_NAME, 'Versions');
  await expect(versions.getByTestId('version-1')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download v1' })).toHaveCount(0);
  await page.context().close();
});

test('temizlik: proje arşivlenir', async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});
