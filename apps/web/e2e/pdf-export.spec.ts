import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, login } from './helpers.js';

// İşaretlemeli PDF dışa aktarma (dilim 2.10d, ADR 0023)
test.describe.configure({ mode: 'serial' });

const sample = (name: string) =>
  fileURLToPath(new URL(`../../../samples/${name}`, import.meta.url));
const A = 'revizyon-A.pdf';
const B = 'revizyon-B.pdf';
const RUN = Date.now().toString(36).toUpperCase();
let project: { id: string; rootFolderId: string };
let docA: { id: string; latestVersion: { id: string } };

async function session(browser: Browser, user: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, user);
  await expect(page.getByTestId('current-user')).toBeVisible();
  return page;
}

/** Görüntüleyici tuvallerindeki kırmızı piksel sayısı (orijinal paftada kırmızı yok) */
async function redPixels(page: Page) {
  return page.evaluate(() => {
    let red = 0;
    for (const c of document.querySelectorAll<HTMLCanvasElement>(
      '[data-testid="pdf-canvas"] canvas',
    )) {
      const ctx = c.getContext('2d');
      if (!ctx || !c.width || !c.height) continue;
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < d.length; i += 4)
        if ((d[i] ?? 0) > 180 && (d[i + 1] ?? 0) < 120 && (d[i + 2] ?? 0) < 120) red++;
    }
    return red;
  });
}

async function openInViewer(page: Page, name: string) {
  await page.goto(`/projects/${project.id}`);
  await page.getByRole('link', { name: `${name} görüntüle` }).click();
  await expect(page.getByTestId('pdf-page')).toContainText('Sayfa 1 /');
}

test.beforeAll(async ({ browser }) => {
  await (await session(browser, 'editor')).context().close();
  const admin = await session(browser, 'admin');
  project = await api(admin, 'POST', '/projects', {
    name: `E2E Dışa aktarma ${RUN}`,
    code: `E2E-PE-${RUN}`,
  });
  await api(admin, 'POST', `/projects/${project.id}/members`, {
    email: 'editor@cde.local',
    rootLevel: 'edit',
  });
  await admin.context().close();
});

test('editor PDF seçer; tek dosya işaretlemeli PDF, birden çoğu ZIP iner', async ({ browser }) => {
  test.slow();
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  for (const f of [A, B]) {
    await page.getByTestId('file-input').setInputFiles(sample(f));
    await expect(page.getByTestId(`upload-${f}`)).toHaveAttribute('data-status', 'done');
  }
  const contents = await api<{
    documents: { id: string; name: string; latestVersion: { id: string } }[];
  }>(page, 'GET', `/folders/${project.rootFolderId}`);
  const found = contents.documents.find((d) => d.name === A);
  if (!found) throw new Error('A yok');
  docA = found;
  // Yayımlanmış, dolgulu kırmızı dikdörtgen
  const m = await api<{ id: string }>(page, 'POST', `/versions/${docA.latestVersion.id}/markups`, {
    page: 1,
    shape: {
      kind: 'rect',
      points: [
        [0.1, 0.1],
        [0.5, 0.5],
      ],
    },
    style: { stroke: '#e03131', width: 4, fill: '#e03131', fontSize: 14 },
  });
  await api(page, 'PATCH', `/markups/${m.id}`, { published: true });

  // İki dosya: ZIP
  await page.reload();
  await page.getByLabel(`${A} seç`).check();
  await page.getByLabel(`${B} seç`).check();
  await page.getByRole('button', { name: 'Dışa aktar (2)' }).click();
  let modal = page.getByRole('dialog', { name: 'PDF olarak dışa aktar' });
  await expect(modal.getByTestId('export-summary')).toContainText('2 PDF tek ZIP olarak iner');
  await modal.getByLabel('Taslak Issue pinleri').uncheck();
  await expect(modal.getByLabel('Tümünü seç')).not.toBeChecked();
  await modal.getByLabel('Tümünü seç').check();
  await expect(modal.getByLabel('Taslak Issue pinleri')).toBeChecked();
  const [zip] = await Promise.all([
    page.waitForEvent('download'),
    modal.getByRole('button', { name: 'Dışa aktar' }).click(),
  ]);
  expect(zip.suggestedFilename()).toMatch(/^Dışa aktarılan_\d{8}_\d{2}\.\d{2}\.zip$/);
  const zipBytes = await readFile((await zip.path()) ?? '');
  expect(zipBytes.includes(Buffer.from(A))).toBe(true);
  expect(zipBytes.includes(Buffer.from(B))).toBe(true);
  await expect(modal).toBeHidden();

  // Tek dosya: PDF; geri yüklenip görüntüleyicide açılınca işaretleme sayfanın içinde
  await page.getByLabel(`${A} seç`).check();
  await page.getByRole('button', { name: 'Dışa aktar (1)' }).click();
  modal = page.getByRole('dialog', { name: 'PDF olarak dışa aktar' });
  const [pdf] = await Promise.all([
    page.waitForEvent('download'),
    modal.getByRole('button', { name: 'Dışa aktar' }).click(),
  ]);
  expect(pdf.suggestedFilename()).toBe(A);
  const exported = join(tmpdir(), `disa-aktarilan-${RUN}.pdf`);
  await pdf.saveAs(exported);
  await page.getByTestId('file-input').setInputFiles(exported);
  await expect(page.getByTestId(`upload-disa-aktarilan-${RUN}.pdf`)).toHaveAttribute(
    'data-status',
    'done',
  );

  await openInViewer(page, A);
  // Görüntüleyici işaretlemeyi SVG katmanında çizer; tuvalde (PDF'in kendisinde) kırmızı yok
  await expect.poll(() => redPixels(page)).toBe(0);
  await openInViewer(page, `disa-aktarilan-${RUN}.pdf`);
  await expect.poll(() => redPixels(page), { timeout: 15_000 }).toBeGreaterThan(1000);
  await page.context().close();
});

test('PDF olmayan seçimde dışa aktarma çıkmaz', async ({ browser }) => {
  const page = await session(browser, 'editor');
  await page.goto(`/projects/${project.id}`);
  await page.getByTestId('file-input').setInputFiles({
    name: 'not.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('metin'),
  });
  await expect(page.getByTestId('upload-not.txt')).toHaveAttribute('data-status', 'done');
  await page.getByLabel('not.txt seç').check();
  await expect(page.getByRole('button', { name: 'İndir (1)' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Dışa aktar/ })).toHaveCount(0);
  await page.context().close();
});
