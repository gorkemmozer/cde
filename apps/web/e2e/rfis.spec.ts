import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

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
  await expect(viewer.getByRole('tab', { name: 'Üyeler' })).toBeVisible();
  await expect(viewer.getByRole('tab', { name: 'RFI' })).toHaveCount(0);

  const admin = await session(browser, 'admin');
  await admin.goto(`/projects/${project.id}/settings`);
  const panel = admin.getByRole('region', { name: 'Bilgi talepleri (RFI) yetkileri' });
  for (const [who, level] of [
    ['Mehmet Düzenleyici', 'Oluşturan'],
    ['Zeynep Görüntüleyici', 'İnceleyen'],
  ] as const) {
    await pick(admin, panel, 'Araç yetkisi hedef türü', 'Kişi');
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
  await expect(viewer.getByRole('tab', { name: 'RFI' })).toBeVisible();
  await viewer.context().close();
  await admin.context().close();
});

test('oluşturan RFI açar ve yöneticiye gönderir', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await page.getByRole('tab', { name: 'RFI' }).click();
  await expect(page.getByText('Henüz RFI yok.')).toBeVisible();
  await page.getByRole('button', { name: 'Yeni RFI' }).click();
  const modal = page.getByRole('dialog', { name: 'Yeni RFI' });
  await modal.getByLabel('Başlık').fill('Kolon donatısı');
  await modal.getByLabel('Soru').fill('C3 kolonunda etriye aralığı nedir?');
  await pick(page, modal, 'RFI yöneticisi', 'Ayşe Yönetici');
  await modal.getByRole('combobox', { name: 'İnceleyenler' }).click();
  await page.getByRole('option', { name: 'Zeynep Görüntüleyici', exact: true }).click();
  await page.keyboard.press('Escape');
  await modal.getByRole('combobox', { name: 'Öncelik' }).click();
  await page.getByRole('option', { name: 'Yüksek', exact: true }).click();
  await modal.getByRole('button', { name: 'Gönder' }).click();

  const drawer = page.getByRole('dialog', { name: 'RFI #1 Kolon donatısı' });
  await expect(drawer.getByText('Gönderim bekliyor')).toBeVisible();
  await expect(drawer.getByText('Ayşe Yönetici').first()).toBeVisible();
  // Oluşturan gönderilen RFI'da eylem yapamaz ve düzenleyemez
  await expect(drawer.getByTestId('rfi-actions')).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: 'Düzenle' })).toHaveCount(0);
  rfiUrl = new URL(page.url()).pathname;
  await page.keyboard.press('Escape');
  const row = page.getByTestId('rfi-row-1');
  await expect(row).toContainText('Ayşe Yönetici');
  await expect(row).toContainText('Yüksek');
  await page.context().close();
});

test('yönetici incelemeye açar; inceleyen yanıtlayınca cevaplandı olur', async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await admin.goto(rfiUrl);
  const drawer = admin.getByRole('dialog', { name: 'RFI #1 Kolon donatısı' });
  await drawer.getByRole('button', { name: 'İncelemeye aç' }).click();
  await expect(drawer.getByText('İncelemede (inceleyenlerde)')).toBeVisible();
  await expect(drawer.getByTestId('rfi-reviewers')).toContainText('Bekleniyor');

  const viewer = await session(browser, 'viewer');
  await viewer.goto(rfiUrl);
  const vd = viewer.getByRole('dialog', { name: 'RFI #1 Kolon donatısı' });
  await vd.getByLabel('Yanıtınız').fill('Ø8/10, sarılma bölgesinde Ø8/5');
  await vd.getByRole('button', { name: 'Yanıtla' }).click();
  await expect(vd.getByText('Cevaplandı (yöneticide)')).toBeVisible();
  // Top artık yöneticide: inceleyen yanıtını değiştiremez
  await expect(vd.getByRole('button', { name: 'Yanıtı düzenle' })).toHaveCount(0);
  await expect(vd.getByTestId('rfi-responses')).toContainText('Ø8/10');
  await viewer.context().close();

  await admin.reload();
  await expect(drawer.getByTestId('rfi-reviewers')).toContainText('Yanıtladı');
  await admin.context().close();
});

test('yönetici yanıtı seçip kapatır; resmi yanıt ve etkinlik görünür', async ({ browser }) => {
  const admin = await session(browser, 'admin');
  await admin.goto(rfiUrl);
  const drawer = admin.getByRole('dialog', { name: 'RFI #1 Kolon donatısı' });
  await drawer.getByRole('button', { name: 'Kapat', exact: true }).click();
  const modal = admin.getByRole('dialog', { name: 'Kapat' });
  const confirm = modal.getByRole('button', { name: 'Kapat', exact: true });
  await expect(confirm).toBeDisabled();
  // Ayar kapalıyken resmi yanıt yazılamaz, yalnızca yanıtlardan seçilir
  await expect(modal.getByLabel('Ya da resmi yanıtı yazın')).toHaveCount(0);
  await modal.getByRole('checkbox', { name: /Zeynep Görüntüleyici/ }).check();
  await confirm.click();
  await expect(drawer.getByText('Kapalı', { exact: true })).toBeVisible();
  await expect(drawer.getByTestId('rfi-official-response')).toContainText('Ø8/10');
  await expect(drawer.getByTestId('rfi-actions')).toHaveCount(0);

  await drawer.getByLabel('Yorum').fill('Uygulamaya iletildi');
  await drawer.getByRole('button', { name: 'Yorum ekle' }).click();
  const activity = drawer.getByTestId('rfi-activity');
  await expect(activity).toContainText('Uygulamaya iletildi');
  await expect(activity).toContainText('"İncelemeye aç" · Gönderim bekliyor → İncelemede');
  await expect(activity).toContainText('"Kapat" · Cevaplandı → Kapalı');

  // Durum süzgeci
  await admin.goto(`/projects/${project.id}/rfis`);
  await expect(admin.getByTestId('rfi-row-1')).toContainText('Kapalı');
  await admin.getByRole('combobox', { name: 'Durum süzgeci' }).click();
  await admin.getByRole('option', { name: 'Taslak', exact: true }).click();
  await expect(admin.getByText('Süzgece uyan RFI yok.')).toBeVisible();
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
  const ed = editor.getByRole('dialog', { name: `RFI #${draft.number} Taslak soru` });
  await expect(ed.getByText('Taslak', { exact: true })).toBeVisible();
  await ed.getByRole('button', { name: 'Düzenle' }).click();
  await ed.getByLabel('Başlık').fill('Cephe derzi');
  await pick(editor, ed, 'RFI yöneticisi', 'Ayşe Yönetici');
  await ed.getByRole('button', { name: 'Kaydet' }).click();
  const renamed = editor.getByRole('dialog', { name: `RFI #${draft.number} Cephe derzi` });
  await expect(renamed.getByTestId('rfi-activity')).toContainText('düzenledi: başlık, yönetici');
  await renamed.getByRole('button', { name: 'Gönder' }).click();
  await expect(renamed.getByText('Gönderim bekliyor', { exact: true })).toBeVisible();
  await editor.context().close();

  const admin = await session(browser, 'admin');
  await admin.goto(`/projects/${project.id}/rfis/${draft.id}`);
  const drawer = admin.getByRole('dialog', { name: `RFI #${draft.number} Cephe derzi` });
  await drawer.getByRole('button', { name: 'Kapat', exact: true }).click();
  const modal = admin.getByRole('dialog', { name: 'Kapat' });
  const confirm = modal.getByRole('button', { name: 'Kapat', exact: true });
  await expect(confirm).toBeDisabled();
  await modal.getByLabel('Resmi yanıt').fill('Detay paftasında: 10 mm');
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
  await page.getByRole('button', { name: 'Yeni RFI' }).click();
  const form = page.getByRole('dialog', { name: 'Yeni RFI' });
  await pick(page, form, 'RFI tipi', 'Cephe');
  await expect(form.getByRole('combobox', { name: 'RFI yöneticisi' })).toHaveValue('Ayşe Yönetici');
  const due = new Date();
  due.setDate(due.getDate() + 5);
  await expect(form.getByLabel('Termin')).toHaveValue(due.toISOString().slice(0, 10));
  await form.getByLabel('Başlık').fill('Panel ankrajı');
  await form.getByLabel('Soru').fill('Ankraj aralığı?');
  await form.getByRole('button', { name: 'Taslak kaydet' }).click();

  const drawer = page.getByRole('dialog', { name: /RFI #\d+ Panel ankrajı/ });
  await drawer.locator('input[type=file]').setInputFiles({
    name: 'saha-foto.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await expect(drawer.getByTestId('attachment-saha-foto.png')).toBeVisible();
  await expect(drawer.getByTestId('rfi-activity')).toContainText('ek ekledi: saha-foto.png');

  await drawer.getByRole('button', { name: 'Dosya bağla' }).click();
  const picker = page.getByRole('dialog', { name: 'Dosya bağla' });
  await picker.getByLabel('Dosya ara').fill('cok-sayfali');
  await picker.getByTestId('pick-cok-sayfali-3.pdf').getByRole('button', { name: 'Bağla' }).click();
  const ref = drawer.getByTestId('rfi-reference-cok-sayfali-3.pdf');
  await expect(ref).toContainText('v1');
  await expect(drawer.getByTestId('rfi-activity')).toContainText(
    'dosya bağladı: cok-sayfali-3.pdf',
  );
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
  await pick(admin, fields, 'Yeni RFI alanı türü', 'Liste');
  await fields.getByLabel('RFI alanı seçenekleri').fill('A Paketi\nB Paketi');
  await fields.getByRole('button', { name: 'RFI alanı ekle' }).click();
  await expect(fields.getByTestId('rfi-field-Paket')).toContainText('A Paketi, B Paketi');

  await admin.getByRole('button', { name: 'Cephe tipini düzenle' }).click();
  const modal = admin.getByRole('dialog', { name: 'Tip: Cephe' });
  await modal.getByRole('combobox', { name: 'Tipteki özel alanlar' }).click();
  await admin.getByRole('option', { name: 'Paket', exact: true }).click();
  await admin.keyboard.press('Escape');
  await modal.getByLabel('Paket zorunlu').check();
  await modal.getByLabel('Öncelik').check();
  await modal.getByRole('button', { name: 'Kaydet' }).click();
  await expect(modal).toBeHidden();
  await admin.context().close();

  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}/rfis`);
  await page.getByRole('button', { name: 'Yeni RFI' }).click();
  const form = page.getByRole('dialog', { name: 'Yeni RFI' });
  await pick(page, form, 'RFI tipi', 'Cephe');
  await form.getByLabel('Başlık').fill('Derz dolgusu');
  await form.getByLabel('Soru').fill('Hangi mastik?');
  await form.getByRole('button', { name: 'Gönder' }).click();
  await expect(
    form.getByText(/Zorunlu alanlar eksik: (Paket, Öncelik|Öncelik, Paket)/),
  ).toBeVisible();
  await pick(page, form, 'Paket', 'B Paketi');
  await pick(page, form, 'Öncelik', 'Düşük');
  await form.getByRole('button', { name: 'Gönder' }).click();
  const drawer = page.getByRole('dialog', { name: /RFI #\d+ Derz dolgusu/ });
  await expect(drawer.getByText('B Paketi')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Dışa aktar' }).click();
  const exp = page.getByRole('dialog', { name: 'RFI raporu' });
  const download = page.waitForEvent('download');
  await exp.getByRole('button', { name: 'İndir' }).click();
  expect((await download).suggestedFilename()).toBe('RFI raporu.xlsx');
  await page.context().close();
});
