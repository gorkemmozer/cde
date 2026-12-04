import {
  displayMatrix,
  displaySize,
  displayToPdf,
  normalizeRotation,
  type PageRotation,
} from '@cde/shared';
import { degrees, PDFDocument, StandardFonts } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { exportPdf, PdfExportError, wrapText } from './pdf-export.js';

/** Medya kutusu kaydırılmış, kırpma kutusu daha küçük, döndürülmüş tek sayfalık PDF */
async function samplePdf(rotation: number) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  page.setMediaBox(10, 20, 400, 300);
  page.setCropBox(30, 40, 300, 200);
  page.setRotation(degrees(rotation));
  return doc.save();
}

describe('sayfa koordinatları pdf.js görünümüyle aynı', () => {
  for (const rotation of [0, 90, 180, 270] as PageRotation[]) {
    it(`/Rotate ${rotation}`, async () => {
      const pdf = await getDocument({ data: await samplePdf(rotation) }).promise;
      const page = await pdf.getPage(1);
      const viewport = page.getViewport({ scale: 1 });
      const box = { x1: 30, y1: 40, x2: 330, y2: 240 };
      const size = displaySize(rotation, box);
      expect([size.width, size.height]).toEqual([viewport.width, viewport.height]);
      const m = displayMatrix(rotation, box);
      for (const [u, v] of [
        [0, 0],
        [1, 0],
        [0.25, 0.75],
        [1, 1],
      ] as const) {
        const d = [u * size.width, v * size.height] as const;
        const user = displayToPdf(rotation, box, d);
        const [vx, vy] = viewport.convertToViewportPoint(user[0], user[1]);
        expect(vx).toBeCloseTo(d[0], 6);
        expect(vy).toBeCloseTo(d[1], 6);
        // Matris (SVG y'si ters) aynı noktayı verir
        const [p, q] = [d[0], -d[1]];
        expect(m[0] * p + m[2] * q + m[4]).toBeCloseTo(user[0], 6);
        expect(m[1] * p + m[3] * q + m[5]).toBeCloseTo(user[1], 6);
      }
      await pdf.cleanup();
    });
  }

  it('döndürme 90 katına yuvarlanır, negatif açı normalleşir', () => {
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(450)).toBe(90);
    expect(normalizeRotation(0)).toBe(0);
  });
});

describe('exportPdf', () => {
  const style = { stroke: '#e03131', width: 2, fill: null, fontSize: 14 };

  it('işaretleme ve pin içerik akışına eklenir; Türkçe metin gömülü yazı tipiyle', async () => {
    const out = await exportPdf(
      await samplePdf(90),
      [
        {
          page: 1,
          shape: {
            kind: 'rect',
            points: [
              [0.1, 0.1],
              [0.5, 0.5],
            ],
          },
          style,
        },
        {
          page: 1,
          shape: {
            kind: 'cloud',
            points: [
              [0.5, 0.5],
              [0.9, 0.9],
            ],
          },
          style,
        },
        {
          page: 1,
          shape: {
            kind: 'text',
            points: [
              [0.1, 0.6],
              [0.6, 0.9],
            ],
            text: 'Şerit ğüçİı kontrol',
          },
          style,
        },
        {
          page: 2,
          shape: {
            kind: 'line',
            points: [
              [0, 0],
              [1, 1],
            ],
          },
          style,
        },
      ],
      [{ page: 1, x: 0.5, y: 0.5, label: '12', color: '#228be6', dimmed: false }],
    );
    // Yazı tipi tam gömülür: pdf-lib alt kümelemesi (subset) glifleri düşürüyordu (metin çıkarma
    // yine çalıştığı için yalnızca görüntüde fark ediliyor); Noto Sans ≈ 550 KB
    expect(out.length).toBeGreaterThan(400_000);
    const pdf = await getDocument({ data: out.slice() }).promise;
    expect(pdf.numPages).toBe(1);
    const page = await pdf.getPage(1);
    const text = await page.getTextContent();
    expect(text.items.map((i) => ('str' in i ? i.str : '')).join(' ')).toContain('Şerit ğüçİı');
    expect(text.items.map((i) => ('str' in i ? i.str : ''))).toContain('12');
    expect((await page.getOperatorList()).fnArray.length).toBeGreaterThan(10);
    await pdf.cleanup();
  });

  it('işaretleme yoksa dosya değişmeden döner; okunamayan PDF hata verir', async () => {
    const src = await samplePdf(0);
    expect(await exportPdf(src, [], [])).toBe(src);
    await expect(exportPdf(new TextEncoder().encode('PDF değil'), [], [])).rejects.toBeInstanceOf(
      PdfExportError,
    );
    // Başlığı PDF olan bozuk dosya: pdf-lib sayfasız açar
    await expect(
      exportPdf(new TextEncoder().encode('%PDF-1.4 bozuk'), [], []),
    ).rejects.toBeInstanceOf(PdfExportError);
    // Geçerli ama sayfasız PDF: işaretleme sessizce kaybolmaz
    const empty = await (await PDFDocument.create()).save({ addDefaultPage: false });
    await expect(
      exportPdf(
        empty,
        [
          {
            page: 1,
            shape: {
              kind: 'line',
              points: [
                [0, 0],
                [1, 1],
              ],
            },
            style,
          },
        ],
        [],
      ),
    ).rejects.toBeInstanceOf(PdfExportError);
  });

  it('damga: satırlar sayfada, Türkçe ve kalın yazı tipiyle', async () => {
    const out = await exportPdf(
      await samplePdf(0),
      [
        {
          page: 1,
          shape: {
            kind: 'stamp',
            points: [
              [0.2, 0.2],
              [0.8, 0.6],
            ],
            stamp: {
              template: 'İnceleme',
              style: {
                color: '#c92a2a',
                opacity: 1,
                borderWidth: 2,
                corner: 'rounded',
                align: 'center',
              },
              lines: [
                { type: 'title', value: 'Uygulama Onayı' },
                { type: 'status', value: 'Yorumlarla onaylandı' },
              ],
            },
          },
          style: { ...style, fontSize: 10 },
        },
      ],
      [],
    );
    const pdf = await getDocument({ data: out.slice() }).promise;
    const items = (await (await pdf.getPage(1)).getTextContent()).items.map((i) =>
      'str' in i ? i.str : '',
    );
    expect(items).toContain('Uygulama Onayı');
    expect(items).toContain('Yorumlarla onaylandı');
    await pdf.cleanup();
  });

  it('metin kutu genişliğine sarılır; uzun kelime bölünür', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const lines = wrapText('aaa bbb ccc\nddddddddddddddddddddd', font, 10, 40);
    expect(lines.slice(0, 2)).toEqual(['aaa bbb', 'ccc']);
    expect(lines.slice(2).join('')).toBe('ddddddddddddddddddddd');
    for (const l of lines) expect(font.widthOfTextAtSize(l, 10)).toBeLessThanOrEqual(40);
  });
});
