// RFI raporları (dilim 3.1e; Forma: Export RFIs / RFI report): XLSX liste, PDF özet ve ayrıntılı
// rapor. Ortak yazı tipi, tarih ve PDF yardımcıları `reports/common.ts`.
import {
  LOCATION_PATH_SEPARATOR,
  neutralizeFormula,
  RFI_IMPACT_LABELS,
  RFI_PRIORITY_LABELS,
  RFI_STATUS_LABELS,
  type CustomField,
  type Rfi,
  type RfiResponse,
} from '@cde/shared';
import ExcelJS from 'exceljs';
import {
  customText,
  dateTime,
  day,
  finish,
  GRAY,
  MARGIN,
  newPdf,
  pdfFieldPairs,
  pdfTable,
  type ReportComment,
} from '../reports/common.js';

export interface RfiReportData {
  title: string;
  projectName: string;
  exportedBy: string;
  exportedAt: Date;
  rfis: Rfi[];
  /** Sınır nedeniyle rapora girmeyen RFI sayısı */
  omitted: number;
  customFields: CustomField[];
  options: {
    cover: boolean;
    customFields: boolean;
    responses: boolean;
    comments: boolean;
    photos: boolean;
  };
  responses: ReadonlyMap<string, RfiResponse[]>;
  comments: ReadonlyMap<string, ReportComment[]>;
  photos: ReadonlyMap<string, Buffer[]>;
}

const names = (list: readonly { name: string }[]) => list.map((p) => p.name).join(', ');
const reviewersText = (r: Rfi) =>
  r.reviewers
    .map((x) => `${x.name}${x.responded ? ' ✓' : x.skipped ? ' (skipped)' : ''}`)
    .join(', ');
const impact = (v: Rfi['costImpact']) => (v ? RFI_IMPACT_LABELS[v] : '');
const reportFields = (d: RfiReportData) => (d.options.customFields ? d.customFields : []);

// --- XLSX ---

export async function rfisXlsx(d: RfiReportData): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = d.exportedBy;
  wb.created = d.exportedAt;
  const ws = wb.addWorksheet('RFI', { views: [{ state: 'frozen', ySplit: 1 }] });
  const date = (v: string | null) => (v ? new Date(v) : null);
  const columns: {
    header: string;
    width: number;
    value: (r: Rfi) => string | number | Date | null;
  }[] = [
    { header: 'No', width: 7, value: (r) => r.number },
    { header: 'Title', width: 40, value: (r) => r.title },
    { header: 'Status', width: 16, value: (r) => RFI_STATUS_LABELS[r.status] },
    { header: 'Type', width: 18, value: (r) => r.type.name },
    { header: 'Ball in court', width: 22, value: (r) => names(r.ballInCourt) },
    { header: 'RFI manager', width: 20, value: (r) => r.manager?.name ?? '' },
    { header: 'Coordinator', width: 20, value: (r) => r.coordinator?.name ?? '' },
    { header: 'Reviewers', width: 30, value: reviewersText },
    {
      header: 'Priority',
      width: 10,
      value: (r) => (r.priority ? RFI_PRIORITY_LABELS[r.priority] : ''),
    },
    { header: 'Due date', width: 12, value: (r) => date(r.dueDate) },
    { header: 'Question', width: 50, value: (r) => r.question },
    { header: 'Suggested answer', width: 40, value: (r) => r.suggestedAnswer ?? '' },
    { header: 'Official response', width: 50, value: (r) => r.officialResponse ?? '' },
    { header: 'Cost impact', width: 12, value: (r) => impact(r.costImpact) },
    { header: 'Schedule impact', width: 12, value: (r) => impact(r.scheduleImpact) },
    { header: 'Discipline', width: 14, value: (r) => r.discipline ?? '' },
    { header: 'Category', width: 14, value: (r) => r.category ?? '' },
    {
      header: 'Location',
      width: 28,
      value: (r) => r.location?.path.join(LOCATION_PATH_SEPARATOR) ?? '',
    },
    { header: 'External ID', width: 14, value: (r) => r.externalId ?? '' },
    { header: 'Created by', width: 20, value: (r) => r.createdBy.name },
    { header: 'Created', width: 17, value: (r) => new Date(r.createdAt) },
    { header: 'Submitted', width: 17, value: (r) => date(r.submittedAt) },
    { header: 'Closed', width: 17, value: (r) => date(r.closedAt) },
    ...reportFields(d).map((f) => ({
      header: f.name,
      width: 18,
      value: (r: Rfi) => {
        const v = r.custom[f.id];
        return typeof v === 'number' ? v : customText(v);
      },
    })),
  ];
  ws.columns = columns.map((c) => ({ header: neutralizeFormula(c.header), width: c.width }));
  for (const r of d.rfis)
    ws.addRow(
      columns.map((c) => {
        const v = c.value(r);
        // Kullanıcı metni formül olarak çalışmasın (XLSX enjeksiyonu)
        return typeof v === 'string' ? neutralizeFormula(v) : v;
      }),
    );
  ws.getRow(1).font = { bold: true };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  for (const name of ['Due date', 'Created', 'Submitted', 'Closed']) {
    const col = ws.getColumn(columns.findIndex((c) => c.header === name) + 1);
    col.numFmt = name === 'Due date' ? 'dd/mm/yyyy' : 'dd/mm/yyyy hh:mm';
  }
  if (d.omitted)
    ws.addRow([`${d.omitted} RFIs were left out because of the format limit.`]).font = {
      italic: true,
    };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// --- PDF ---

function cover(doc: PDFKit.PDFDocument, d: RfiReportData) {
  const counts = new Map<Rfi['status'], number>();
  for (const r of d.rfis) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
  doc.moveDown(6);
  doc.font('b').fontSize(24).fillColor('black').text(d.title);
  doc.moveDown(0.5);
  doc.font('r').fontSize(12).fillColor(GRAY);
  doc.text(`Project: ${d.projectName}`);
  doc.text(`Prepared by: ${d.exportedBy}`);
  doc.text(`Date: ${dateTime(d.exportedAt)}`);
  doc.text(`RFIs: ${d.rfis.length}`);
  doc.moveDown();
  doc.fillColor('black');
  for (const [status, n] of counts) doc.text(`${RFI_STATUS_LABELS[status]}: ${n}`);
  if (d.omitted) {
    doc.moveDown();
    doc.fillColor('#c92a2a').text(`${d.omitted} RFIs were left out because of the format limit.`);
  }
  doc.addPage();
}

/** Özet: yatay A4 tablo */
export function rfisSummaryPdf(d: RfiReportData): Promise<Buffer> {
  const doc = newPdf(d.title, d.exportedBy, 'landscape');
  if (d.options.cover) cover(doc, d);
  doc.font('b').fontSize(14).fillColor('black').text(d.title, MARGIN, MARGIN);
  doc.moveDown(0.5);
  pdfTable<Rfi>(
    doc,
    [
      { h: 'No', w: 40, v: (r) => String(r.number) },
      { h: 'Title', w: 220, v: (r) => r.title },
      { h: 'Status', w: 90, v: (r) => RFI_STATUS_LABELS[r.status] },
      { h: 'Ball in court', w: 110, v: (r) => names(r.ballInCourt) },
      { h: 'Manager', w: 100, v: (r) => r.manager?.name ?? '' },
      { h: 'Due date', w: 60, v: (r) => day(r.dueDate) },
      { h: 'Created by', w: 0, v: (r) => r.createdBy.name },
    ],
    d.rfis,
  );
  if (d.rfis.length === 0) doc.font('r').fontSize(11).text('No RFIs match this report.');
  return finish(doc, d.title, d.projectName);
}

/** Ayrıntılı: RFI başına bölüm (alanlar, soru, resmi yanıt, yanıtlar, fotoğraflar, yorumlar) */
export function rfisDetailPdf(d: RfiReportData): Promise<Buffer> {
  const doc = newPdf(d.title, d.exportedBy, 'portrait');
  if (d.options.cover) cover(doc, d);
  const width = doc.page.width - 2 * MARGIN;
  const bottom = () => doc.page.height - MARGIN - 20;
  const ensure = (h: number) => {
    if (doc.y + h > bottom()) doc.addPage();
  };
  const block = (title: string, body: string) => {
    ensure(40);
    doc.moveDown(0.3);
    doc.font('b').fontSize(10).fillColor('black').text(title, MARGIN, doc.y, { width });
    doc.font('r').fontSize(10).text(body, { width });
  };

  d.rfis.forEach((r, n) => {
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
    doc
      .font('b')
      .fontSize(14)
      .fillColor('black')
      .text(`RFI #${r.number} ${r.title}`, MARGIN, doc.y, {
        width,
      });
    doc.moveDown(0.3);
    pdfFieldPairs(doc, [
      ['Status', RFI_STATUS_LABELS[r.status]],
      ['Type', r.type.name],
      ['Ball in court', names(r.ballInCourt)],
      ['RFI manager', r.manager?.name ?? ''],
      ...(r.coordinator ? [['Coordinator', r.coordinator.name] as [string, string]] : []),
      ['Reviewers', reviewersText(r)],
      ['Due date', day(r.dueDate)],
      ['Priority', r.priority ? RFI_PRIORITY_LABELS[r.priority] : ''],
      ['Cost impact', impact(r.costImpact)],
      ['Schedule impact', impact(r.scheduleImpact)],
      ['Location', r.location?.path.join(LOCATION_PATH_SEPARATOR) ?? ''],
      ['Discipline', r.discipline ?? ''],
      ['Created by', `${r.createdBy.name} · ${dateTime(r.createdAt)}`],
      ['Closed', r.closedAt ? dateTime(r.closedAt) : ''],
      ...reportFields(d)
        .filter((f) => r.custom[f.id] !== undefined)
        .map((f): [string, string] => [f.name, customText(r.custom[f.id])]),
    ]);
    block('Question', r.question);
    if (r.suggestedAnswer) block('Suggested answer', r.suggestedAnswer);
    if (r.officialResponse) block('Official response', r.officialResponse);

    const responses = d.options.responses ? (d.responses.get(r.id) ?? []) : [];
    if (responses.length) {
      ensure(30);
      doc.moveDown(0.5);
      doc.font('b').fontSize(10).fillColor('black').text('Responses', MARGIN, doc.y, { width });
      for (const x of responses) {
        ensure(30);
        doc
          .font('r')
          .fontSize(8)
          .fillColor(GRAY)
          .text(`${x.author.name} · ${dateTime(x.updatedAt)}`, {
            width,
          });
        doc.font('r').fontSize(10).fillColor('black').text(x.body, { width });
      }
    }

    const photos = d.options.photos ? (d.photos.get(r.id) ?? []) : [];
    if (photos.length) {
      ensure(30);
      doc.moveDown(0.5);
      doc.font('b').fontSize(10).fillColor('black').text('Photos', MARGIN, doc.y, { width });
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
            .text('(image could not be read)', x, doc.y + 4);
        }
      });
      doc.y += ph + 12;
      doc.x = MARGIN;
    }

    const comments = d.options.comments ? (d.comments.get(r.id) ?? []) : [];
    if (comments.length) {
      ensure(30);
      doc.moveDown(0.5);
      doc.font('b').fontSize(10).fillColor('black').text('Comments', MARGIN, doc.y, { width });
      for (const c of comments) {
        ensure(30);
        doc
          .font('r')
          .fontSize(8)
          .fillColor(GRAY)
          .text(`${c.author} · ${dateTime(c.createdAt)}`, { width });
        doc.font('r').fontSize(10).fillColor('black').text(c.body, { width });
      }
    }
  });
  if (d.rfis.length === 0) doc.font('r').fontSize(11).text('No RFIs match this report.');
  return finish(doc, d.title, d.projectName);
}
