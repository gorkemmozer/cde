// Issue raporları (dilim 2.6c; Forma: Export Issues and Issues Reports): XLSX özet, PDF özet ve
// ayrıntılı rapor. Sunucuda üretilir; Türkçe karakterler için gömülü Noto Sans (OFL).
import {
  ISSUE_PRIORITY_LABELS,
  ISSUE_STATUS_LABELS,
  LOCATION_PATH_SEPARATOR,
  neutralizeFormula,
  type CustomField,
  type CustomValue,
  type Issue,
} from '@cde/shared';
import ExcelJS from 'exceljs';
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

export interface ReportData {
  title: string;
  projectName: string;
  exportedBy: string;
  exportedAt: Date;
  issues: Issue[];
  /** Sınır nedeniyle rapora girmeyen Issue sayısı */
  omitted: number;
  customFields: CustomField[];
  options: { cover: boolean; customFields: boolean; comments: boolean; photos: boolean };
  comments: ReadonlyMap<string, ReportComment[]>;
  photos: ReadonlyMap<string, Buffer[]>;
}

const dateTime = (d: Date | string) =>
  new Date(d).toLocaleString('tr-TR', {
    timeZone: REPORT_TIME_ZONE,
    dateStyle: 'short',
    timeStyle: 'short',
  });
/** YYYY-MM-DD → GG.AA.YYYY */
const day = (d: string | null) => (d ? d.split('-').reverse().join('.') : '');
const customText = (v: CustomValue | undefined) =>
  v === undefined
    ? ''
    : Array.isArray(v)
      ? v.join(', ')
      : typeof v === 'number'
        ? v.toLocaleString('tr-TR')
        : v;
const placementText = (i: Issue) =>
  i.placement
    ? `${i.placement.documentName} v${i.placement.versionNumber}` +
      (i.placement.kind === 'pdf' ? ` · sayfa ${i.placement.page}` : ' · model')
    : i.placementHidden
      ? '(erişim yok)'
      : '';
const reportFields = (d: ReportData) => (d.options.customFields ? d.customFields : []);

// --- XLSX ---

export async function issuesXlsx(d: ReportData): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = d.exportedBy;
  wb.created = d.exportedAt;
  const ws = wb.addWorksheet('Issue', { views: [{ state: 'frozen', ySplit: 1 }] });
  const columns: {
    header: string;
    width: number;
    value: (i: Issue) => string | number | Date | null;
  }[] = [
    { header: 'No', width: 7, value: (i) => i.number },
    { header: 'Başlık', width: 40, value: (i) => i.title },
    { header: 'Durum', width: 14, value: (i) => ISSUE_STATUS_LABELS[i.status] },
    { header: 'Kategori', width: 16, value: (i) => i.type.category },
    { header: 'Tip', width: 20, value: (i) => i.type.name },
    {
      header: 'Öncelik',
      width: 10,
      value: (i) => (i.priority ? ISSUE_PRIORITY_LABELS[i.priority] : ''),
    },
    { header: 'Açıklama', width: 50, value: (i) => i.description ?? '' },
    { header: 'Atanan', width: 22, value: (i) => i.assignee?.name ?? '' },
    { header: 'İzleyiciler', width: 26, value: (i) => i.watchers.map((w) => w.name).join(', ') },
    { header: 'Oluşturan', width: 20, value: (i) => i.createdBy.name },
    { header: 'Oluşturma', width: 17, value: (i) => new Date(i.createdAt) },
    { header: 'Başlangıç', width: 12, value: (i) => (i.startDate ? new Date(i.startDate) : null) },
    { header: 'Termin', width: 12, value: (i) => (i.dueDate ? new Date(i.dueDate) : null) },
    {
      header: 'Konum',
      width: 28,
      value: (i) => i.location?.path.join(LOCATION_PATH_SEPARATOR) ?? '',
    },
    { header: 'Konum ayrıntısı', width: 24, value: (i) => i.locationDetail ?? '' },
    {
      header: 'Kök neden',
      width: 24,
      value: (i) => (i.rootCause ? `${i.rootCause.category} › ${i.rootCause.name}` : ''),
    },
    { header: 'Yerleşim', width: 30, value: placementText },
    ...reportFields(d).map((f) => ({
      header: f.name,
      width: 18,
      value: (i: Issue) => {
        const v = i.custom[f.id];
        return typeof v === 'number' ? v : customText(v);
      },
    })),
  ];
  ws.columns = columns.map((c) => ({ header: neutralizeFormula(c.header), width: c.width }));
  for (const i of d.issues)
    ws.addRow(
      columns.map((c) => {
        const v = c.value(i);
        // Kullanıcı metni formül olarak çalışmasın (CSV/XLSX enjeksiyonu)
        return typeof v === 'string' ? neutralizeFormula(v) : v;
      }),
    );
  ws.getRow(1).font = { bold: true };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  for (const name of ['Oluşturma', 'Başlangıç', 'Termin']) {
    const col = ws.getColumn(columns.findIndex((c) => c.header === name) + 1);
    col.numFmt = name === 'Oluşturma' ? 'dd.mm.yyyy hh:mm' : 'dd.mm.yyyy';
  }
  if (d.omitted)
    ws.addRow([`Sınır nedeniyle ${d.omitted} Issue rapora alınmadı.`]).font = { italic: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// --- PDF ---

const MARGIN = 40;
const GRAY = '#666666';

function newPdf(d: ReportData, layout: 'portrait' | 'landscape') {
  const doc = new PDFDocument({
    size: 'A4',
    layout,
    margin: MARGIN,
    bufferPages: true,
    info: { Title: d.title, Author: d.exportedBy, Creator: 'CDE' },
  });
  doc.registerFont('r', FONT_REGULAR);
  doc.registerFont('b', FONT_BOLD);
  doc.font('r');
  return doc;
}

function finish(doc: PDFKit.PDFDocument, d: ReportData): Promise<Buffer> {
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  // Alt bilgi: rapor adı ve sayfa numarası. Alt kenar boşluğuna yazılan metin pdfkit'te yeni
  // sayfa açtırır; yazarken boşluk geçici olarak sıfırlanır.
  const range = doc.bufferedPageRange();
  for (let p = range.start; p < range.start + range.count; p++) {
    doc.switchToPage(p);
    const margins = doc.page.margins;
    doc.page.margins = { ...margins, bottom: 0 };
    const bottom = doc.page.height - MARGIN + 12;
    doc.font('r').fontSize(8).fillColor(GRAY);
    doc.text(`${d.title} · ${d.projectName}`, MARGIN, bottom, {
      lineBreak: false,
      width: doc.page.width / 2,
    });
    doc.text(`Sayfa ${p + 1} / ${range.count}`, doc.page.width / 2, bottom, {
      width: doc.page.width / 2 - MARGIN,
      align: 'right',
      lineBreak: false,
    });
    doc.page.margins = margins;
  }
  doc.end();
  return done;
}

function cover(doc: PDFKit.PDFDocument, d: ReportData) {
  const counts = new Map<string, number>();
  for (const i of d.issues) counts.set(i.status, (counts.get(i.status) ?? 0) + 1);
  doc.moveDown(6);
  doc.font('b').fontSize(24).fillColor('black').text(d.title);
  doc.moveDown(0.5);
  doc.font('r').fontSize(12).fillColor(GRAY);
  doc.text(`Proje: ${d.projectName}`);
  doc.text(`Hazırlayan: ${d.exportedBy}`);
  doc.text(`Tarih: ${dateTime(d.exportedAt)}`);
  doc.text(`Issue sayısı: ${d.issues.length}`);
  doc.moveDown();
  doc.fillColor('black');
  for (const [status, n] of counts)
    doc.text(`${ISSUE_STATUS_LABELS[status as Issue['status']]}: ${n}`);
  if (d.omitted) {
    doc.moveDown();
    doc.fillColor('#c92a2a').text(`Sınır nedeniyle ${d.omitted} Issue rapora alınmadı.`);
  }
  doc.addPage();
}

/** Özet: yatay A4 tablo (Forma: Issue summary report) */
export function issuesSummaryPdf(d: ReportData): Promise<Buffer> {
  const doc = newPdf(d, 'landscape');
  if (d.options.cover) cover(doc, d);
  const cols = [
    { h: 'No', w: 40, v: (i: Issue) => String(i.number) },
    { h: 'Başlık', w: 230, v: (i: Issue) => i.title },
    { h: 'Durum', w: 80, v: (i: Issue) => ISSUE_STATUS_LABELS[i.status] },
    { h: 'Tip', w: 120, v: (i: Issue) => `${i.type.category} › ${i.type.name}` },
    { h: 'Atanan', w: 110, v: (i: Issue) => i.assignee?.name ?? '' },
    { h: 'Öncelik', w: 55, v: (i: Issue) => (i.priority ? ISSUE_PRIORITY_LABELS[i.priority] : '') },
    { h: 'Termin', w: 60, v: (i: Issue) => day(i.dueDate) },
    { h: 'Oluşturan', w: 0, v: (i: Issue) => i.createdBy.name },
  ];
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
  doc.font('b').fontSize(14).fillColor('black').text(d.title, MARGIN, MARGIN);
  doc.moveDown(0.5);
  header();
  doc.font('r').fontSize(9);
  for (const i of d.issues) {
    const h = Math.max(...cols.map((c) => doc.heightOfString(c.v(i), { width: c.w - 6 }))) + 6;
    if (doc.y + h > bottom()) {
      doc.addPage();
      doc.y = MARGIN;
      header();
      doc.font('r').fontSize(9);
    }
    const y = doc.y;
    let x = MARGIN;
    for (const c of cols) {
      doc.fillColor('black').text(c.v(i), x + 3, y + 3, { width: c.w - 6 });
      x += c.w;
    }
    doc
      .moveTo(MARGIN, y + h)
      .lineTo(MARGIN + width, y + h)
      .lineWidth(0.5)
      .stroke('#dddddd');
    doc.y = y + h + 1;
  }
  return finish(doc, d);
}

/** Ayrıntılı: Issue başına bölüm (alanlar, açıklama, özel alanlar, fotoğraflar, yorumlar) */
export function issuesDetailPdf(d: ReportData): Promise<Buffer> {
  const doc = newPdf(d, 'portrait');
  if (d.options.cover) cover(doc, d);
  const width = doc.page.width - 2 * MARGIN;
  const bottom = () => doc.page.height - MARGIN - 20;
  const ensure = (h: number) => {
    if (doc.y + h > bottom()) doc.addPage();
  };
  const field = (label: string, value: string, x: number, y: number, w: number) => {
    doc.font('r').fontSize(8).fillColor(GRAY).text(label, x, y, { width: w });
    doc
      .font('r')
      .fontSize(10)
      .fillColor('black')
      .text(value || '—', x, doc.y, { width: w });
    return doc.y;
  };

  d.issues.forEach((i, n) => {
    if (n > 0) {
      ensure(160);
      doc.moveDown();
      doc
        .moveTo(MARGIN, doc.y)
        .lineTo(MARGIN + width, doc.y)
        .lineWidth(1)
        .stroke('#cccccc');
      doc.moveDown(0.5);
    }
    doc.font('b').fontSize(14).fillColor('black').text(`#${i.number} ${i.title}`, MARGIN, doc.y, {
      width,
    });
    doc.moveDown(0.3);
    const pairs: [string, string][] = [
      ['Durum', ISSUE_STATUS_LABELS[i.status]],
      ['Tip', `${i.type.category} › ${i.type.name}`],
      ['Atanan', i.assignee?.name ?? ''],
      ['Öncelik', i.priority ? ISSUE_PRIORITY_LABELS[i.priority] : ''],
      ['Başlangıç', day(i.startDate)],
      ['Termin', day(i.dueDate)],
      ['Oluşturan', `${i.createdBy.name} · ${dateTime(i.createdAt)}`],
      ['İzleyiciler', i.watchers.map((w) => w.name).join(', ')],
      ['Konum', i.location?.path.join(LOCATION_PATH_SEPARATOR) ?? ''],
      ['Konum ayrıntısı', i.locationDetail ?? ''],
      ['Kök neden', i.rootCause ? `${i.rootCause.category} › ${i.rootCause.name}` : ''],
      ['Yerleşim', placementText(i)],
      ...reportFields(d)
        .filter((f) => i.custom[f.id] !== undefined)
        .map((f): [string, string] => [f.name, customText(i.custom[f.id])]),
    ];
    const colW = (width - 20) / 2;
    for (let k = 0; k < pairs.length; k += 2) {
      ensure(40);
      const y = doc.y;
      const [a, b] = [pairs[k], pairs[k + 1]];
      const y1 = a ? field(a[0], a[1], MARGIN, y, colW) : y;
      const y2 = b ? field(b[0], b[1], MARGIN + colW + 20, y, colW) : y;
      doc.y = Math.max(y1, y2) + 4;
    }
    if (i.description) {
      ensure(40);
      doc.font('b').fontSize(10).text('Açıklama', MARGIN, doc.y, { width });
      doc.font('r').fontSize(10).text(i.description, { width });
    }
    const photos = d.options.photos ? (d.photos.get(i.id) ?? []) : [];
    if (photos.length) {
      ensure(30);
      doc.moveDown(0.5);
      doc.font('b').fontSize(10).text('Fotoğraflar', MARGIN, doc.y, { width });
      const pw = (width - 20) / 3;
      const ph = pw * 0.75;
      photos.forEach((img, k) => {
        if (k % 3 === 0) {
          ensure(ph + 10);
          if (k > 0) doc.y += ph + 8;
        }
        const x = MARGIN + (k % 3) * (pw + 10);
        try {
          doc.image(img, x, doc.y + 4, { fit: [pw, ph], align: 'center', valign: 'center' });
        } catch {
          doc
            .font('r')
            .fontSize(8)
            .fillColor(GRAY)
            .text('(görsel okunamadı)', x, doc.y + 4);
        }
      });
      doc.y += ph + 12;
      doc.x = MARGIN;
    }
    const comments = d.options.comments ? (d.comments.get(i.id) ?? []) : [];
    if (comments.length) {
      ensure(30);
      doc.moveDown(0.5);
      doc.font('b').fontSize(10).fillColor('black').text('Yorumlar', MARGIN, doc.y, { width });
      for (const c of comments) {
        ensure(30);
        doc
          .font('r')
          .fontSize(8)
          .fillColor(GRAY)
          .text(`${c.author} · ${dateTime(c.createdAt)}`, {
            width,
          });
        doc.font('r').fontSize(10).fillColor('black').text(c.body, { width });
      }
    }
  });
  if (d.issues.length === 0) doc.font('r').fontSize(11).text('Rapora uyan Issue yok.');
  return finish(doc, d);
}
