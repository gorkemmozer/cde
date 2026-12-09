import { expect, test, type Browser, type Page } from '@playwright/test';
import { login, sidebarLink } from './helpers.js';

// Üç kullanıcı ayrı tarayıcı oturumlarında; senaryo sıralı ilerler.
test.describe.configure({ mode: 'serial' });

const code = `E2E-${Date.now().toString(36).toUpperCase()}`;
const projectName = `E2E Projesi ${code}`;
let projectUrl: string;

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).not.toHaveText("Couldn't load your profile");
  return page;
}

test('editor ve viewer bir kez giriş yapar (üye olarak eklenebilmek için)', async ({ browser }) => {
  for (const user of ['editor', 'viewer']) {
    const page = await session(browser, user);
    await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
    // Proje açma yetkisi yok
    await expect(page.getByRole('button', { name: 'New project' })).toHaveCount(0);
    await page.context().close();
  }
});

test('admin proje açar, klasör oluşturur ve üye ekler', async ({ browser }) => {
  const page = await session(browser, 'admin');

  // Geçersiz kod istemcide reddedilir
  await page.getByRole('button', { name: 'New project' }).click();
  const dialog = page.getByRole('dialog', { name: 'New project' });
  await dialog.getByLabel('Project name').fill(projectName);
  await dialog.getByLabel('Project code').fill('a b');
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(dialog.getByText(/Code: 2–20 characters/)).toBeVisible();

  await dialog.getByLabel('Project code').fill(code.toLowerCase());
  await dialog.getByRole('button', { name: 'Create project' }).click();

  // Proje sayfasına yönlenir; kök klasör boş
  // Proje adı ve kodu kenar çubuğundaki kartta; sayfa başlığı kök klasör
  await expect(page.getByTestId('project-card')).toContainText(projectName);
  await expect(page.getByTestId('project-card')).toContainText(code);
  await expect(page.getByRole('heading', { name: 'Project Files' })).toBeVisible();
  await expect(page.getByText('This folder is empty')).toBeVisible();
  projectUrl = new URL(page.url()).pathname;

  await page.getByRole('button', { name: 'New folder' }).click();
  await page.getByRole('dialog').getByLabel('Folder name').fill('Mimari');
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('link', { name: /Mimari/ })).toBeVisible();

  // Aynı ad: API'nin Türkçe hatası gösterilir
  await page.getByRole('button', { name: 'New folder' }).click();
  await page.getByRole('dialog').getByLabel('Folder name').fill('Mimari');
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText(
    'An item named "Mimari" already exists',
  );
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

  // Üyeler
  await sidebarLink(page, 'People').click();
  await expect(page.getByTestId('member-admin')).toContainText('(you)');

  // Kurum listelerine şirket ve rol (admin proje açabildiği için ekleyebilir)
  const company = `Yapı Çelik ${code}`;
  const role = `Statik Mühendisi ${code}`;
  await page.getByLabel('New company').fill(company);
  await page.getByRole('button', { name: 'Add company' }).click();
  await expect(page.getByLabel('New company')).toHaveValue('');
  await page.getByLabel('New role').fill(role);
  await page.getByRole('button', { name: 'Add role' }).click();
  await expect(page.getByLabel('New role')).toHaveValue('');

  // Üye eklerken şirket, rol ve kök klasör seviyesi seçilir (ADR 0010)
  const addMember = async (email: string, level: string, withCompany = false) => {
    await page.getByLabel('Member email').fill(email);
    if (withCompany) {
      await page.getByRole('combobox', { name: 'New member company' }).click();
      await page.getByRole('option', { name: company }).click();
      await page.getByRole('combobox', { name: 'New member roles' }).click();
      await page.getByRole('option', { name: role }).click();
      await page.keyboard.press('Escape');
    }
    await page.getByRole('combobox', { name: 'Root folder permission' }).click();
    await page.getByRole('option', { name: level, exact: true }).click();
    await page.getByRole('button', { name: 'Add member' }).click();
  };
  await addMember('editor@cde.local', 'Edit', true);
  await expect(page.getByTestId('member-editor')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'editor company' })).toHaveValue(company);
  await expect(page.getByTestId('member-editor')).toContainText(role);
  await addMember('viewer@cde.local', 'View + download');
  await expect(page.getByTestId('member-viewer')).toBeVisible();

  // Kayıtlı olmayan kullanıcı
  await addMember('kimse@cde.local', 'View + download');
  await expect(page.getByRole('alert')).toContainText(
    'must sign in once and verify their email first',
  );

  // Son yönetici kendini yöneticilikten çıkaramaz; iyimser anahtar geri döner
  const adminSwitch = page.getByRole('switch', { name: 'admin project admin' });
  await expect(adminSwitch).toBeChecked();
  await adminSwitch.click({ force: true });
  await expect(page.getByRole('alert')).toHaveText(
    'The project’s last administrator cannot be removed',
  );
  await expect(adminSwitch).toBeChecked();

  // Şirket değişikliği kalıcıdır
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'editor company' })).toHaveValue(company);
  await page.context().close();
});

test('editor projeyi görür, alt klasör açar ama üye yönetemez', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.getByRole('link', { name: projectName }).click();
  await expect(page.getByTestId('project-card')).toContainText(projectName);

  await page.getByRole('link', { name: /Mimari/ }).click();
  await expect(page.getByRole('heading', { name: 'Mimari' })).toBeVisible();
  await expect(page.getByTestId('breadcrumb')).toContainText('Project Files');
  await page.getByRole('button', { name: 'New folder' }).click();
  await page.getByRole('dialog').getByLabel('Folder name').fill('Paftalar');
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('link', { name: /Paftalar/ })).toBeVisible();

  // Breadcrumb ile köke dönüş
  await page.getByRole('link', { name: 'Project Files' }).click();
  await expect(page.getByRole('link', { name: /Mimari/ })).toBeVisible();

  await sidebarLink(page, 'People').click();
  await expect(page.getByTestId('member-admin')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add member' })).toHaveCount(0);
  await page.context().close();
});

test('viewer projeyi görür ama klasör açamaz', async ({ browser }) => {
  const page = await session(browser, 'viewer');
  await page.goto(projectUrl);
  await expect(page.getByRole('link', { name: /Mimari/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New folder' })).toHaveCount(0);
  await page.context().close();
});

test('admin projeyi arşivler; proje listeden ve erişimden kalkar', async ({ browser }) => {
  const page = await session(browser, 'admin');
  await page.goto(`${projectUrl}/settings`);
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Archive project' }).click();
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: projectName })).toHaveCount(0);
  await page.context().close();

  const viewer = await session(browser, 'viewer');
  await viewer.goto(projectUrl);
  await expect(viewer.getByRole('alert')).toHaveText('Project not found');
  await viewer.context().close();
});
