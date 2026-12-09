import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login, sidebarLink } from './helpers.js';

// RFI arayüzü (dilim 3.1b, ADR 0030): yetki paneli, oluşturma ve gönderme, inceleme, yanıt,
// resmi yanıtla kapatma — varsayılan iş akışı baştan sona üç kullanıcıyla
test.describe.configure({ mode: 'serial' });

const PDF = fileURLToPath(new URL('../../../samples/cok-sayfali-3.pdf', import.meta.url));

let project: { id: string; rootFolderId: string };
let rfiUrl = '';

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

async function pick(
  page: Page,
  scope: ReturnType<Page['getByRole']>,
  label: string,
  option: string,
) {
  await scope.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

test.beforeAll(async ({ browser }) => {
  for (const u of ['editor', 'viewer']) await (await session(browser, u)).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: 'E2E RFI',
    code: `E2E-RF-${Date.now().toString(36).toUpperCase()}`,
  });
  for (const email of ['editor@cde.local', 'viewer@cde.local'])
    await api(admin, 'POST', `/projects/${project.id}/members`, { email });
  await admin.context().close();
});

test.afterAll(async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await api(admin, 'DELETE', `/projects/${project.id}`);
  await admin.context().close();
});

test('yönetici RFI yetkisi verir; sekme yalnızca yetkisi olana görünür', async ({ browser }) => {
  const viewer = await session(browser, 'viewer');
  await viewer.goto(`/projects/${project.id}`);
  await expect(sidebarLink(viewer, 'People')).toBeVisible();
  await expect(sidebarLink(viewer, 'RFIs')).toHaveCount(0);

  const admin = await session(browser, 'admin');
  await admin.goto(`/projects/${project.id}/settings`);
  const panel = admin.getByRole('region', { name: 'Bilgi talepleri (RFI) yetkileri' });
  for (const [who, level] of [
    ['Mehmet Düzenleyici', 'Oluşturan'],
    ['Zeynep Görüntüleyici', 'İnceleyen'],
  ] as const) {
    await pick(admin, panel, 'Araç yetkisi hedef türü', 'Person');
    await pick(admin, panel, 'Araç yetkisi hedefi', who);
    await pick(admin, panel, 'Araç yetkisi seviyesi', level);
    await panel.getByRole('button', { name: 'Yetki ver' }).click();
    await expect(panel.getByTestId(`tool-permission-${who}`)).toContainText(level);
  }
  // Issues paneli etkilenmez
  await expect(
    admin
      .getByRole('region', { name: 'Sorunlar (Issues) yetkileri' })
      .getByText('Yönetici dışında kimsenin bu araçta yetkisi yok.'),
  ).toBeVisible();

  await viewer.reload();
  await expect(sidebarLink(viewer, 'RFIs')).toBeVisible();
  await viewer.context().close();
  await admin.context().close();
});

test('oluşturan RFI açar ve yöneticiye gönderir', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await sidebarLink(page, 'RFIs').click();
  await expect(page.getByTestId('empty-state')).toContainText('No RFIs yet');
  await page.getByRole('button', { name: 'Create RFI' }).click();
  const modal = page.getByRole('dialog', { name: 'Create RFI' });
  await modal.getByLabel('Title').fill('Kolon donatısı');
  await modal.getByLabel('Question').fill('C3 kolonunda etriye aralığı nedir?');
  await pick(page, modal, 'RFI manager', 'Ayşe Yönetici');
  await modal.getByRole('combobox', { name: 'Reviewers', exact: true }).click();
  await page.getByRole('option', { name: 'Zeynep Görüntüleyici', exact: true }).click();
  await page.keyboard.press('Escape');
  await modal.getByRole('combobox', { name: 'Priority' }).click();
  await page.getByRole('option', { name: 'High', exact: true }).click();
  await modal.getByRole('button', { name: 'Submit' }).click();

  const drawer = page.getByRole('region', { name: 'RFI #1' });
  await expect(drawer.getByText('Submitted')).toBeVisible();
  await expect(drawer.getByText('Ayşe Yönetici').first()).toBeVisible();
  // Oluşturan gönderilen RFI'da eylem yapamaz ve düzenleyemez
  await expect(drawer.getByTestId('rfi-actions')).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  rfiUrl = new URL(page.url()).pathname;
  await drawer.getByRole('button', { name: 'Close' }).click();
  const row = page.getByTestId('rfi-row-1');
  await expect(row).toContainText('Ayşe Yönetici');
  await expect(row).toContainText('High');
  await page.context().close();
});

test('yönetici incelemeye açar; inceleyen yanıtlayınca cevaplandı olur', async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await admin.goto(rfiUrl);
  const drawer = admin.getByRole('region', { name: 'RFI #1' });
  await drawer.getByRole('button', { name: 'Start review' }).click();
  await expect(drawer.getByText('In review (with reviewers)')).toBeVisible();
  await expect(drawer.getByTestId('rfi-reviewers')).toContainText('Waiting');

  const viewer = await session(browser, 'viewer');
  await viewer.goto(rfiUrl);
  const vd = viewer.getByRole('region', { name: 'RFI #1' });
  await vd.getByRole('radio', { name: /Responses/ }).click();
  await vd.getByLabel('Your response').fill('Ø8/10, sarılma bölgesinde Ø8/5');
  await vd.getByRole('button', { name: 'Respond' }).click();
  // Top artık yöneticide: inceleyen yanıtını değiştiremez
  await expect(vd.getByRole('button', { name: 'Edit response' })).toHaveCount(0);
  await expect(vd.getByTestId('rfi-responses')).toContainText('Ø8/10');
  await vd.getByRole('radio', { name: 'Details' }).click();
  await expect(vd.getByText('Answered (with manager)')).toBeVisible();
  await viewer.context().close();

  await admin.reload();
  await expect(drawer.getByTestId('rfi-reviewers')).toContainText('Responded');
  await admin.context().close();
});

test('yönetici yanıtı seçip kapatır; resmi yanıt ve etkinlik görünür', async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await admin.goto(rfiUrl);
  const drawer = admin.getByRole('region', { name: 'RFI #1' });
  await drawer.getByRole('button', { name: 'Close RFI' }).click();
  const modal = admin.getByRole('dialog', { name: 'Close RFI' });
  const confirm = modal.getByRole('button', { name: 'Close RFI' });
  await expect(confirm).toBeDisabled();
  // Ayar kapalıyken resmi yanıt yazılamaz, yalnızca yanıtlardan seçilir
  await expect(modal.getByLabel('Or write the official response')).toHaveCount(0);
  await modal.getByRole('checkbox', { name: /Zeynep Görüntüleyici/ }).check();
  await confirm.click();
  await expect(drawer.getByText('Closed', { exact: true })).toBeVisible();
  await expect(drawer.getByTestId('rfi-official-response')).toContainText('Ø8/10');
  await expect(drawer.getByTestId('rfi-actions')).toHaveCount(0);

  await drawer.getByRole('radio', { name: /Activity/ }).click();
  await drawer.getByLabel('Comment').fill('Uygulamaya iletildi');
  await drawer.getByRole('button', { name: 'Add comment' }).click();
  const activity = drawer.getByTestId('rfi-activity');
  await expect(activity).toContainText('Uygulamaya iletildi');
  await expect(activity).toContainText('"Start review" · Submitted → In review');
  await expect(activity).toContainText('"Close RFI" · Answered → Closed');

  // Durum süzgeci
  await admin.goto(`/projects/${project.id}/rfis`);
  await expect(admin.getByTestId('rfi-row-1')).toContainText('Closed');
  await admin.getByRole('button', { name: 'Filter', exact: true }).click();
  await admin.getByRole('combobox', { name: 'Status filter' }).click();
  await admin.getByRole('option', { name: 'Draft', exact: true }).click();
  await admin.keyboard.press('Escape');
  await admin.getByRole('button', { name: 'Done' }).click();
  await expect(admin.getByTestId('empty-state')).toContainText('No RFIs match these filters');
  await admin.context().close();
});

test('erken kapatmada resmi yanıt yazılır; taslağı oluşturan düzenler', async ({ browser }) => {
  const editor = await session(browser, 'editor');
  const draft = await api<{ id: string; number: number }>(
    editor,
    'POST',
    `/projects/${project.id}/rfis`,
    { title: 'Taslak soru', question: 'Ne zaman?' },
  );
  await editor.goto(`/projects/${project.id}/rfis/${draft.id}`);
  const ed = editor.getByRole('region', { name: `RFI #${draft.number}` });
  await expect(ed.getByText('Draft', { exact: true })).toBeVisible();
  await ed.getByRole('button', { name: 'Edit' }).click();
  await ed.getByLabel('Title').fill('Cephe derzi');
  await pick(editor, ed, 'RFI manager', 'Ayşe Yönetici');
  await ed.getByRole('button', { name: 'Save' }).click();
  await expect(ed.getByRole('heading', { name: 'Cephe derzi' })).toBeVisible();
  await ed.getByRole('button', { name: 'Submit' }).click();
  await expect(ed.getByText('Submitted', { exact: true })).toBeVisible();
  await ed.getByRole('radio', { name: /Activity/ }).click();
  await expect(ed.getByTestId('rfi-activity')).toContainText('edited title, manager');
  await editor.context().close();

  const admin = await session(browser, 'admin');
  await admin.goto(`/projects/${project.id}/rfis/${draft.id}`);
  const drawer = admin.getByRole('region', { name: `RFI #${draft.number}` });
  await drawer.getByRole('button', { name: 'Close RFI' }).click();
  const modal = admin.getByRole('dialog', { name: 'Close RFI' });
  const confirm = modal.getByRole('button', { name: 'Close RFI' });
  await expect(confirm).toBeDisabled();
  await modal.getByLabel('Official response').fill('Detay paftasında: 10 mm');
  await confirm.click();
  await expect(drawer.getByTestId('rfi-official-response')).toContainText('10 mm');
  await admin.context().close();
});

test('yönetici RFI tipi ve ayarı düzenler; yeni RFI tipin varsayılanlarını alır, ek ve dosya bağlanır', async ({
  browser,
}) => {
  const admin = await session(browser, 'admin');
  await admin.goto(`/projects/${project.id}/settings`);
  await admin.getByRole('button', { name: 'Yeni tip' }).click();
  const modal = admin.getByRole('dialog', { name: 'Yeni RFI tipi' });
  await modal.getByLabel('Ad').fill('Cephe');
  await pick(admin, modal, 'Varsayılan RFI yöneticisi', 'Ayşe Yönetici');
  await modal.getByLabel('Termin (gün)').fill('5');
  await modal.getByRole('button', { name: 'Kaydet' }).click();
  const row = admin.getByTestId('rfi-type-Cephe');
  await expect(row).toContainText('Ayşe Yönetici');
  await expect(row).toContainText('5 gün');
  // Ayar iyimser değişir ve kaydedilir
  const reopen = admin.getByRole('switch', { name: 'Kapalı RFI yeniden açılabilir' });
  await reopen.click();
  await expect(reopen).toBeChecked();
  await expect
    .poll(
      async () =>
        (
          await api<{ settings: { reopenClosed: boolean } }>(
            admin,
            'GET',
            `/projects/${project.id}/rfi-config`,
          )
        ).settings.reopenClosed,
    )
    .toBe(true);
  // Dosya: proje kökü; düzenleyici görebilsin
  await admin.goto(`/projects/${project.id}`);
  await admin.getByTestId('file-input').setInputFiles(PDF);
  await expect(admin.getByTestId('doc-cok-sayfali-3.pdf')).toBeVisible();
  const editorId = (
    await api<{ userId: string; username: string }[]>(
      admin,
      'GET',
      `/projects/${project.id}/members`,
    )
  ).find((x) => x.username === 'editor')?.userId;
  await api(admin, 'PUT', `/folders/${project.rootFolderId}/permissions`, {
    principalType: 'member',
    principalId: editorId,
    level: 'view',
  });
  await admin.context().close();

  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}/rfis`);
  await page.getByRole('button', { name: 'Create RFI' }).click();
  const form = page.getByRole('dialog', { name: 'Create RFI' });
  await pick(page, form, 'RFI type', 'Cephe');
  await expect(form.getByRole('combobox', { name: 'RFI manager' })).toHaveValue('Ayşe Yönetici');
  const due = new Date();
  due.setDate(due.getDate() + 5);
  await expect(form.getByLabel('Due date')).toHaveValue(due.toISOString().slice(0, 10));
  await form.getByLabel('Title').fill('Panel ankrajı');
  await form.getByLabel('Question').fill('Ankraj aralığı?');
  await form.getByRole('button', { name: 'Save as draft' }).click();

  const drawer = page.getByRole('region', { name: /^RFI #\d+$/ });
  await expect(drawer.getByRole('heading', { name: 'Panel ankrajı' })).toBeVisible();
  await drawer.locator('input[type=file]').setInputFiles({
    name: 'saha-foto.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await expect(drawer.getByTestId('attachment-saha-foto.png')).toBeVisible();

  await drawer.getByRole('button', { name: 'Link a file' }).click();
  const picker = page.getByRole('dialog', { name: 'Link a file' });
  await picker.getByLabel('Search files').fill('cok-sayfali');
  await picker.getByTestId('pick-cok-sayfali-3.pdf').getByRole('button', { name: 'Link' }).click();
  const ref = drawer.getByTestId('rfi-reference-cok-sayfali-3.pdf');
  await expect(ref).toContainText('v1');
  await drawer.getByRole('radio', { name: /Activity/ }).click();
  await expect(drawer.getByTestId('rfi-activity')).toContainText(
    'added an attachment: saha-foto.png',
  );
  await expect(drawer.getByTestId('rfi-activity')).toContainText(
    'linked a file: cok-sayfali-3.pdf',
  );
  await drawer.getByRole('radio', { name: 'Details' }).click();
  await ref.getByRole('link').click();
  await expect(page).toHaveURL(/\/pdf\//);
  await page.context().close();
});

test('özel ve zorunlu alanlar: tipe eklenir, gönderimde istenir; liste Excel olarak indirilir', async ({
  browser,
}) => {
  const admin = await session(browser, 'admin');
  await admin.goto(`/projects/${project.id}/settings`);
  const fields = admin.getByRole('region', { name: 'RFI özel alanları' });
  await fields.getByLabel('Yeni RFI alanı adı').fill('Paket');
  await pick(admin, fields, 'Yeni RFI alanı türü', 'Drop-down list');
  await fields.getByLabel('RFI alanı seçenekleri').fill('A Paketi\nB Paketi');
  await fields.getByRole('button', { name: 'RFI alanı ekle' }).click();
  await expect(fields.getByTestId('rfi-field-Paket')).toContainText('A Paketi, B Paketi');

  await admin.getByRole('button', { name: 'Cephe tipini düzenle' }).click();
  const modal = admin.getByRole('dialog', { name: 'Tip: Cephe' });
  await modal.getByRole('combobox', { name: 'Tipteki özel alanlar' }).click();
  await admin.getByRole('option', { name: 'Paket', exact: true }).click();
  await admin.keyboard.press('Escape');
  await modal.getByLabel('Paket zorunlu').check();
  await modal.getByLabel('Priority').check();
  await modal.getByRole('button', { name: 'Kaydet' }).click();
  await expect(modal).toBeHidden();
  await admin.context().close();

  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}/rfis`);
  await page.getByRole('button', { name: 'Create RFI' }).click();
  const form = page.getByRole('dialog', { name: 'Create RFI' });
  await pick(page, form, 'RFI type', 'Cephe');
  await form.getByLabel('Title').fill('Derz dolgusu');
  await form.getByLabel('Question').fill('Hangi mastik?');
  await form.getByRole('button', { name: 'Submit' }).click();
  await expect(
    form.getByText(/Required fields are missing: (Paket, Priority|Priority, Paket)/),
  ).toBeVisible();
  await pick(page, form, 'Paket', 'B Paketi');
  await pick(page, form, 'Priority', 'Low');
  await form.getByRole('button', { name: 'Submit' }).click();
  const drawer = page.getByRole('region', { name: /^RFI #\d+$/ });
  await expect(drawer.getByText('B Paketi')).toBeVisible();
  await drawer.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Export' }).click();
  const exp = page.getByRole('dialog', { name: 'Export RFIs' });
  const download = page.waitForEvent('download');
  await exp.getByRole('button', { name: 'Download report' }).click();
  expect((await download).suggestedFilename()).toBe('RFI report.xlsx');
  await page.context().close();
});
