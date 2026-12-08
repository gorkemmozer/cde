import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// Klasör aboneliği ve dosya etkinlikleri (dilim 2.10b, ADR 0021)
test.describe.configure({ mode: 'serial' });

const sample = (name: string) =>
  fileURLToPath(new URL(`../../../samples/${name}`, import.meta.url));
const A = 'revizyon-A.pdf';
const B = 'revizyon-B.pdf';
let project: { id: string; rootFolderId: string; name: string };
let cizimler = '';
const RUN = Date.now().toString(36).toUpperCase();
const NAME = `E2E Abonelik ${RUN}`;

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

test.beforeAll(async ({ browser }) => {
  for (const u of ['editor', 'viewer']) await (await session(browser, u)).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: NAME,
    code: `E2E-FS-${RUN}`,
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'editor@cde.local',
    rootLevel: 'edit',
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'viewer@cde.local',
    rootLevel: 'download',
  });
  cizimler = (
    await api<{ id: string }>(admin, 'POST', '/folders', {
      parentId: project.rootFolderId,
      name: 'Çizimler',
    })
  ).id;
  await admin.context().close();
});

test('viewer alt klasörleriyle abone olur; editor yükleyince tek bildirim gelir', async ({
  browser,
}) => {
  const viewer = await session(browser, 'viewer');
  await viewer.goto(`/projects/${project.id}`);
  await viewer.getByRole('button', { name: 'Subscribe' }).click();
  const modal = viewer.getByRole('dialog', { name: 'Subscription: Proje Dosyaları' });
  await modal.getByRole('radio', { name: 'This folder and all its subfolders' }).check();
  await modal.getByRole('button', { name: 'Subscribe' }).click();
  await expect(modal).toBeHidden();
  await expect(viewer.getByRole('button', { name: 'Subscribed' })).toBeVisible();
  await viewer.goto(`/projects/${project.id}/folders/${cizimler}`);
  await expect(viewer.getByRole('button', { name: 'Subscribed (parent folder)' })).toBeVisible();

  const editor = await session(browser, 'editor');
  await editor.goto(`/projects/${project.id}/folders/${cizimler}`);
  for (const f of [A, B]) {
    await editor.getByTestId('file-input').setInputFiles(sample(f));
    await expect(editor.getByTestId(`doc-${f}`)).toBeVisible();
  }
  await editor.context().close();

  await viewer.goto(`/projects/${project.id}`);
  await viewer.getByRole('button', { name: /^Notifications/ }).click();
  const note = viewer
    .getByTestId('notification')
    .filter({ hasText: 'Çizimler klasörüne 2 dosya eklendi' })
    .filter({ hasText: NAME });
  await expect(note).toHaveCount(1);
  await note.click();
  await expect(viewer).toHaveURL(new RegExp(`/folders/${cizimler}$`));
  await expect(viewer.getByTestId(`doc-${A}`)).toBeVisible();

  // Aboneliği bırakır
  await viewer.goto(`/projects/${project.id}`);
  await viewer.getByRole('button', { name: 'Subscribed' }).click();
  const dialog = viewer.getByRole('dialog', { name: 'Subscription: Proje Dosyaları' });
  await dialog.getByRole('button', { name: 'Unsubscribe' }).click();
  // Pencere kapanırken içindeki "Subscribe" düğmesi de görünür (iki eşleşme): önce kapanmasını bekle
  await expect(dialog).toBeHidden();
  await expect(viewer.getByRole('button', { name: 'Subscribe' })).toBeVisible();
  await viewer.context().close();
});

test('editor dosya etkinliklerini görür, süzer ve CSV olarak dışa aktarır', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}/folders/${cizimler}`);
  await page.getByRole('button', { name: `Actions for ${A}` }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const rename = page.getByRole('dialog', { name: 'Rename file' });
  await rename.getByLabel('New name').fill('Kesit-A.pdf');
  await rename.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('doc-Kesit-A.pdf')).toBeVisible();

  await page.getByRole('button', { name: 'Actions for Kesit-A.pdf' }).click();
  await page.getByRole('menuitem', { name: 'Activity' }).click();
  const drawer = page.getByTestId('inspector');
  await expect(drawer.getByRole('radio', { name: 'Activity' })).toBeChecked();
  const rows = drawer.getByTestId('activity');
  await expect(rows).toHaveCount(2);
  await expect(drawer.getByTestId('activity-week')).toContainText('Last 7 days');
  await expect(rows.first()).toContainText('Renamed');
  await expect(rows.first()).toContainText('"revizyon-A.pdf" → "Kesit-A.pdf"');
  await expect(rows.last()).toContainText('Version uploaded');
  await expect(rows.last()).toContainText('v1');

  await drawer.getByRole('combobox', { name: 'Activity' }).click();
  await page.getByRole('option', { name: 'Version uploaded', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(rows).toHaveCount(1);
  await expect(drawer.getByTestId('activity-count')).toHaveText('1 event');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    drawer.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(
    new RegExp(String.raw`^${NAME}_file activity_\d{8}_\d{2}\.\d{2}\.\d{2}\.csv$`),
  );
  const csv = await readFile((await download.path()) ?? '', 'utf8');
  expect(csv).toContain('"File";"Kesit-A.pdf"');
  expect(csv).toContain('"Activity";"Version uploaded"');
  expect(csv).toContain('"Version uploaded";"Mehmet Düzenleyici";"v1"');
  expect(csv).not.toContain('Renamed');
  await page.context().close();

  // İndir seviyesi etkinlikleri göremez (Forma: Düzenle+)
  const viewer = await session(browser, 'viewer');
  await viewer.goto(`/projects/${project.id}/folders/${cizimler}`);
  await viewer.getByRole('button', { name: 'Actions for Kesit-A.pdf' }).click();
  await expect(viewer.getByRole('menuitem', { name: 'Details' })).toBeVisible();
  await expect(viewer.getByRole('menuitem', { name: 'Activity' })).toHaveCount(0);
  await viewer.context().close();
});
