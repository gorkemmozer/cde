// Rapor ortakları (Issue 2.6c, RFI 3.1e): Türkçe karakterler için gömülü Noto Sans (OFL), tarih
// biçimleri, PDF belge açma ve alt bilgi.
import type { CustomValue } from '@cde/shared';
import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';

const require = createRequire(import.meta.url);
const FONT_REGULAR =
  require.resolve('@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf');
const FONT_BOLD = require.resolve('@expo-google-fonts/noto-sans/700Bold/NotoSans_700Bold.ttf');

/** Rapor tarihleri bu saat diliminde yazılır (sunucunun saat dilimi ne olursa olsun) */
export const REPORT_TIME_ZONE = 'Europe/Istanbul';

export interface ReportComment {
  author: string;
  createdAt: Date;
  body: string;
}

export const dateTime = (d: Date | string) =>
  new Date(d)
    .toLocaleString('en-GB', {
      timeZone: REPORT_TIME_ZONE,
      dateStyle: 'short',
      timeStyle: 'short',
    })
    .replace(',', '');
/** YYYY-MM-DD → GG/AA/YYYY (arayüz dili, ADR 0031) */
export const day = (d: string | null) => (d ? d.split('-').reverse().join('/') : '');
export const customText = (v: CustomValue | undefined) =>
  v === undefined
    ? ''
    : Array.isArray(v)
      ? v.join(', ')
      : typeof v === 'number'
        ? v.toLocaleString('en-GB')
        : v;

export const MARGIN = 40;
export const GRAY = '#666666';

export function newPdf(title: string, author: string, layout: 'portrait' | 'landscape') {
  const doc = new PDFDocument({
    size: 'A4',
    layout,
    margin: MARGIN,
    bufferPages: true,
    info: { Title: title, Author: author, Creator: 'Ahen Project Center' },
  });
  doc.registerFont('r', FONT_REGULAR);
  doc.registerFont('b', FONT_BOLD);
  doc.font('r');
  return doc;
}

/** Alt bilgi (rapor adı, sayfa numarası) yazılıp belge bitirilir */
export function finish(
  doc: PDFKit.PDFDocument,
  title: string,
  projectName: string,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  // Alt kenar boşluğuna yazılan metin pdfkit'te yeni sayfa açtırır; yazarken boşluk sıfırlanır
  const range = doc.bufferedPageRange();
  for (let p = range.start; p < range.start + range.count; p++) {
    doc.switchToPage(p);
    const margins = doc.page.margins;
    doc.page.margins = { ...margins, bottom: 0 };
    const bottom = doc.page.height - MARGIN + 12;
    doc.font('r').fontSize(8).fillColor(GRAY);
    doc.text(`${title} · ${projectName}`, MARGIN, bottom, {
      lineBreak: false,
      width: doc.page.width / 2,
    });
    doc.text(`Page ${p + 1} of ${range.count}`, doc.page.width / 2, bottom, {
      width: doc.page.width / 2 - MARGIN,
      align: 'right',
      lineBreak: false,
    });
    doc.page.margins = margins;
  }
  doc.end();
  return done;
}

/** Tablo: başlık satırı ve sayfaya sığmayınca yeni sayfada başlığı yineleyen satırlar */
export function pdfTable<T>(
  doc: PDFKit.PDFDocument,
  cols: { h: string; w: number; v: (row: T) => string }[],
  rows: readonly T[],
) {
  const width = doc.page.width - 2 * MARGIN;
  const last = cols[cols.length - 1];
  if (last) last.w = width - cols.slice(0, -1).reduce((s, c) => s + c.w, 0);
  const bottom = () => doc.page.height - MARGIN - 20;
  const header = () => {
    const y = doc.y;
    doc.rect(MARGIN, y, width, 18).fill('#eeeeee');
    doc.font('b').fontSize(9).fillColor('black');
    let x = MARGIN;
    for (const c of cols) {
      doc.text(c.h, x + 3, y + 4, { width: c.w - 6, lineBreak: false });
      x += c.w;
    }
    doc.y = y + 20;
  };
  header();
  doc.font('r').fontSize(9);
  for (const r of rows) {
    const h = Math.max(...cols.map((c) => doc.heightOfString(c.v(r), { width: c.w - 6 }))) + 6;
    if (doc.y + h > bottom()) {
      doc.addPage();
      doc.y = MARGIN;
      header();
      doc.font('r').fontSize(9);
    }
    const y = doc.y;
    let x = MARGIN;
    for (const c of cols) {
      doc.fillColor('black').text(c.v(r), x + 3, y + 3, { width: c.w - 6 });
      x += c.w;
    }
    doc
      .moveTo(MARGIN, y + h)
      .lineTo(MARGIN + width, y + h)
      .lineWidth(0.5)
      .stroke('#dddddd');
    doc.y = y + h + 1;
  }
}

/** İki sütunlu "etiket: değer" alanları */
export function pdfFieldPairs(doc: PDFKit.PDFDocument, pairs: [string, string][]) {
  const width = doc.page.width - 2 * MARGIN;
  const bottom = () => doc.page.height - MARGIN - 20;
  const field = (label: string, value: string, x: number, y: number, w: number) => {
    doc.font('r').fontSize(8).fillColor(GRAY).text(label, x, y, { width: w });
    doc
      .font('r')
      .fontSize(10)
      .fillColor('black')
      .text(value || '—', x, doc.y, { width: w });
    return doc.y;
  };
  const colW = (width - 20) / 2;
  for (let k = 0; k < pairs.length; k += 2) {
    if (doc.y + 40 > bottom()) doc.addPage();
    const y = doc.y;
    const [a, b] = [pairs[k], pairs[k + 1]];
    const y1 = a ? field(a[0], a[1], MARGIN, y, colW) : y;
    const y2 = b ? field(b[0], b[1], MARGIN + colW + 20, y, colW) : y;
    doc.y = Math.max(y1, y2) + 4;
  }
}
