import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login, sidebarLink } from './helpers.js';

// Issues arayüzü (dilim 2.3b): oluşturma, ek, yorum, bildirim, durum, taslak, tip ayarları
test.describe.configure({ mode: 'serial' });

const code = `E2E-IS-${Date.now().toString(36).toUpperCase()}`;
let project: { id: string };
// 1×1 piksel PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

const pick = async (page: Page, combobox: string, option: string) => {
  await page.getByRole('combobox', { name: combobox }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
};

test.beforeAll(async ({ browser }) => {
  for (const u of ['editor', 'viewer']) await (await session(browser, u)).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', { name: `E2E Issues ${code}`, code });
  const members = ['editor', 'viewer'];
  for (const u of members)
    await api(admin, 'POST', `/projects/${project.id}/members`, { email: `${u}@cde.local` });
  const list = await api<{ userId: string; username: string }[]>(
    admin,
    'GET',
    `/projects/${project.id}/members`,
  );
  const editorId = list.find((m) => m.username === 'editor')?.userId;
  const perms = `/projects/${project.id}/tools/issues/permissions`;
  await api(admin, 'PUT', perms, { principalType: 'all', principalId: 'all', level: 'full' });
  await api(admin, 'PUT', perms, {
    principalType: 'member',
    principalId: editorId,
    level: 'manage',
  });
  await admin.context().close();
});

test.afterAll(async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});

test('editor Issue oluşturur, fotoğraf ekler ve yorum yazar', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await sidebarLink(page, 'Issues').click();
  await expect(page.getByTestId('empty-state')).toContainText('No issues yet');

  await page.getByRole('button', { name: 'Create issue' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create issue' });
  await dialog.getByLabel('Title').fill('Bodrum kat ısı yalıtımı eksik');
  await pick(page, 'Issue type', 'Incomplete work');
  await pick(page, 'Assigned to', 'Zeynep Görüntüleyici');
  await pick(page, 'Priority', 'High');
  await dialog.getByLabel('Due date').fill('2020-01-15');
  await dialog.getByLabel('Description').fill('Kuzey cephe, aks B-C arası.');
  await dialog.getByRole('button', { name: 'Create' }).click();

  const drawer = page.getByRole('region', { name: 'Issue #1' });
  await expect(drawer.getByTestId('issue-fields')).toContainText('Quality › Incomplete work');
  await expect(drawer.getByTestId('issue-fields')).toContainText('Zeynep Görüntüleyici');

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    drawer.getByRole('button', { name: 'Add files or photos' }).click(),
  ]);
  await chooser.setFiles({ name: 'cephe.png', mimeType: 'image/png', buffer: PNG });
  await expect(drawer.getByTestId('attachment-cephe.png')).toBeVisible();
  await expect(drawer.getByRole('img', { name: 'cephe.png' })).toBeVisible();

  await drawer.getByRole('radio', { name: /Activity/ }).click();
  await drawer.getByLabel('Comment').fill('Yarın sabah kontrol edilecek.');
  await drawer.getByRole('button', { name: 'Add comment' }).click();
  await expect(drawer.getByTestId('issue-activity')).toContainText('Yarın sabah kontrol edilecek.');
  await expect(drawer.getByTestId('issue-activity')).toContainText(
    'added an attachment: cephe.png',
  );

  await drawer.getByRole('button', { name: 'Close' }).click();
  await expect(drawer).toHaveCount(0);
  const row = page.getByTestId('issue-1');
  await expect(row).toContainText('High');
  await page.getByRole('button', { name: 'Overdue', exact: true }).click();
  await expect(row).toBeVisible();
  await page.getByLabel('Search issues').fill('isi yalitimi');
  await expect(row).toBeVisible();
  await page.getByLabel('Search issues').fill('çatı');
  await expect(row).toHaveCount(0);
  await page.context().close();
});

test("atanan kişi bildirimle Issue'yu açar ve kapatır; e-posta gider", async ({ browser }) => {
  const page = await session(browser, 'viewer');
  await page.getByRole('button', { name: /Notifications \(\d+ unread\)/ }).click();
  await page
    .getByTestId('notification')
    .filter({ hasText: 'Bodrum kat ısı yalıtımı eksik' })
    .first()
    .click();
  const drawer = page.getByRole('region', { name: 'Issue #1' });
  await expect(drawer).toBeVisible();
  await drawer.getByRole('combobox', { name: 'Status', exact: true }).click();
  await page.getByRole('option', { name: 'Closed', exact: true }).click();
  await drawer.getByRole('radio', { name: /Activity/ }).click();
  await expect(drawer.getByTestId('issue-activity')).toContainText(
    'changed the status: Open → Closed',
  );
  await page.context().close();

  // Geliştirme yığınında worker Mailpit'e gönderir (prod yığınında ayrı Mailpit)
  test.skip(!!process.env.E2E_EXTERNAL, 'Mailpit yalnızca geliştirme yığınında');
  await expect
    .poll(
      async () => {
        const res = await fetch(
          `http://localhost:8025/api/v1/search?query=${encodeURIComponent(`to:viewer@cde.local subject:"${code}"`)}`,
        ).catch(() => null);
        const body = (await res?.json().catch(() => null)) as {
          messages?: { Subject: string }[];
        } | null;
        return body?.messages?.map((m) => m.Subject) ?? [];
      },
      { timeout: 30_000 },
    )
    .toContainEqual(
      expect.stringContaining('Issue #1 Bodrum kat ısı yalıtımı eksik: assigned to you'),
    );
});

test('taslak kaydedilir, yönet+ görür, oluşturan yayımlar', async ({ browser }) => {
  const page = await session(browser, 'viewer');
  await page.goto(`/projects/${project.id}/issues`);
  await page.getByRole('button', { name: 'Create issue' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create issue' });
  await dialog.getByLabel('Title').fill('Taslak gözlem');
  await pick(page, 'Issue type', 'Observation');
  await dialog.getByRole('button', { name: 'Save as draft' }).click();
  const drawer = page.getByRole('region', { name: 'Issue #2' });
  await expect(drawer.getByTestId('issue-fields')).toContainText('Draft');

  const editor = await session(browser, 'editor');
  await editor.goto(`/projects/${project.id}/issues`);
  await expect(editor.getByTestId('issue-2')).toBeVisible(); // yönet+ taslağı görür
  await editor.context().close();

  await drawer.getByRole('button', { name: 'Publish' }).click();
  await expect(drawer.getByTestId('issue-fields')).toContainText('Open');
  await page.context().close();
});

test('yönetici yeni kategori ve tip ekler; pasif tip formda çıkmaz', async ({ browser }) => {
  const page = await session(browser, 'admin');
  await page.goto(`/projects/${project.id}/settings`);
  await page.getByLabel('New category').fill('Mekanik');
  await page.getByRole('button', { name: 'Add category' }).click();
  const mekanik = page.getByTestId('issue-category-Mekanik');
  await mekanik.getByLabel('New type for Mekanik').fill('Sızdırmazlık');
  await mekanik.getByRole('button', { name: 'Add type' }).click();
  await expect(mekanik.getByLabel('Sızdırmazlık type active')).toBeChecked();

  await page.goto(`/projects/${project.id}/issues`);
  await page.getByRole('button', { name: 'Create issue' }).click();
  await page.getByRole('combobox', { name: 'Issue type' }).click();
  await expect(page.getByRole('option', { name: 'Sızdırmazlık' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.goto(`/projects/${project.id}/settings`);
  await page
    .getByTestId('issue-category-Mekanik')
    .getByLabel('Sızdırmazlık type active')
    .click({ force: true });
  await expect(
    page.getByTestId('issue-category-Mekanik').getByLabel('Sızdırmazlık type active'),
  ).not.toBeChecked();
  await page.goto(`/projects/${project.id}/issues`);
  await page.getByRole('button', { name: 'Create issue' }).click();
  await page.getByRole('combobox', { name: 'Issue type' }).click();
  await expect(page.getByRole('option', { name: 'Sızdırmazlık' })).toHaveCount(0);
  await page.context().close();
});
