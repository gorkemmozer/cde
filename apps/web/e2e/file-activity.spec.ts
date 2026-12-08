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
  await viewer.getByRole('button', { name: 'Abone ol' }).click();
  const modal = viewer.getByRole('dialog', { name: 'Abonelik: Proje Dosyaları' });
  await modal.getByRole('radio', { name: 'Bu klasör ve tüm alt klasörleri' }).check();
  await modal.getByRole('button', { name: 'Abone ol' }).click();
  await expect(modal).toBeHidden();
  await expect(viewer.getByRole('button', { name: 'Abone olundu' })).toBeVisible();
  await viewer.goto(`/projects/${project.id}/folders/${cizimler}`);
  await expect(viewer.getByRole('button', { name: 'Abone (üst klasör)' })).toBeVisible();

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
  await viewer.getByRole('button', { name: 'Abone olundu' }).click();
  const dialog = viewer.getByRole('dialog', { name: 'Abonelik: Proje Dosyaları' });
  await dialog.getByRole('button', { name: 'Aboneliği bırak' }).click();
  // Pencere kapanırken içindeki "Abone ol" düğmesi de görünür (iki eşleşme): önce kapanmasını bekle
  await expect(dialog).toBeHidden();
  await expect(viewer.getByRole('button', { name: 'Abone ol' })).toBeVisible();
  await viewer.context().close();
});

test('editor dosya etkinliklerini görür, süzer ve CSV olarak dışa aktarır', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}/folders/${cizimler}`);
  await page.getByRole('button', { name: `${A} işlemleri` }).click();
  await page.getByRole('menuitem', { name: 'Yeniden adlandır' }).click();
  const rename = page.getByRole('dialog', { name: 'Dosyayı yeniden adlandır' });
  await rename.getByLabel('Yeni ad').fill('Kesit-A.pdf');
  await rename.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByTestId('doc-Kesit-A.pdf')).toBeVisible();

  await page.getByRole('button', { name: 'Kesit-A.pdf işlemleri' }).click();
  await page.getByRole('menuitem', { name: 'Etkinlikler' }).click();
  const drawer = page.getByRole('dialog', { name: 'Etkinlikler: Kesit-A.pdf' });
  const rows = drawer.getByTestId('activity');
  await expect(rows).toHaveCount(2);
  await expect(drawer.getByTestId('activity-week')).toContainText('Son 7 gün');
  await expect(rows.first()).toContainText('Yeniden adlandırıldı');
  await expect(rows.first()).toContainText('"revizyon-A.pdf" → "Kesit-A.pdf"');
  await expect(rows.last()).toContainText('Sürüm yüklendi');
  await expect(rows.last()).toContainText('v1');

  await drawer.getByRole('combobox', { name: 'Etkinlik' }).click();
  await page.getByRole('option', { name: 'Sürüm yüklendi', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(rows).toHaveCount(1);
  await expect(drawer.getByTestId('activity-count')).toHaveText('1 etkinlik');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    drawer.getByRole('button', { name: 'Dışa aktar (CSV)' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(
    new RegExp(String.raw`^${NAME}_dosya etkinliği_\d{8}_\d{2}\.\d{2}\.\d{2}\.csv$`),
  );
  const csv = await readFile((await download.path()) ?? '', 'utf8');
  expect(csv).toContain('"Dosya";"Kesit-A.pdf"');
  expect(csv).toContain('"Etkinlik";"Sürüm yüklendi"');
  expect(csv).toContain('"Sürüm yüklendi";"Mehmet Düzenleyici";"v1"');
  expect(csv).not.toContain('Yeniden adlandırıldı');
  await page.context().close();

  // İndir seviyesi etkinlikleri göremez (Forma: Düzenle+)
  const viewer = await session(browser, 'viewer');
  await viewer.goto(`/projects/${project.id}/folders/${cizimler}`);
  await viewer.getByRole('button', { name: 'Kesit-A.pdf işlemleri' }).click();
  await expect(viewer.getByRole('menuitem', { name: 'Ayrıntılar' })).toBeVisible();
  await expect(viewer.getByRole('menuitem', { name: 'Etkinlikler' })).toHaveCount(0);
  await viewer.context().close();
});
