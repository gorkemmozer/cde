// İşaretleme ve Issue pinlerini PDF'e işler (dilim 2.10d, ADR 0023). Şekiller görüntüleyicideki gibi
// (`@cde/viewer2d` SVG katmanı) görünen sayfa uzayında (ölçek 1, sol üst köken) kurulur ve tek bir
// dönüşüm matrisiyle (`displayMatrix`) PDF kullanıcı birimine taşınır: döndürülmüş (`/Rotate`) ve
// kırpılmış sayfalarda da yerinde durur. Çizim sayfa içeriğinin üstüne eklenir (PDF'teki notların
// altında kalabilir; Forma'da da öyle).
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import fontkit from '@pdf-lib/fontkit';
import {
  clip,
  concatTransformationMatrix,
  endPath,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import {
  displayMatrix,
  displaySize,
  normalizeRotation,
  type MarkupShape,
  type MarkupStyle,
  stampTextLines,
  type PdfBox,
  type StampContent,
} from '@cde/shared';

const require = createRequire(import.meta.url);
const FONT_REGULAR =
  require.resolve('@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf');
const FONT_BOLD = require.resolve('@expo-google-fonts/noto-sans/700Bold/NotoSans_700Bold.ttf');
let fonts: Promise<[Uint8Array, Uint8Array]> | null = null;
const loadFonts = () =>
  (fonts ??= Promise.all([readFile(FONT_REGULAR), readFile(FONT_BOLD)]).then(([r, b]) => [
    new Uint8Array(r),
    new Uint8Array(b),
  ]));

export interface ExportMarkup {
  page: number;
  shape: MarkupShape;
  style: MarkupStyle;
}
export interface ExportPin {
  page: number;
  /** Sayfa oranı (0–1, görünen yönde) */
  x: number;
  y: number;
  label: string;
  color: string;
  /** Başka sürüme konmuş pin soluk (görüntüleyicideki gibi) */
  dimmed: boolean;
}

/** Şifreli/bozuk PDF: dışa aktarılamaz (Forma da parola korumalı PDF'i dışa aktarmaz) */
export class PdfExportError extends Error {}

type Pt = readonly [number, number];
const f = (n: number) => (Math.round(n * 1000) / 1000).toString();
const hexColor = (hex: string) =>
  rgb(
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255,
  );
const boxOf = (a: Pt, b: Pt) => ({
  x: Math.min(a[0], b[0]),
  y: Math.min(a[1], b[1]),
  w: Math.abs(a[0] - b[0]),
  h: Math.abs(a[1] - b[1]),
});

/** `@cde/viewer2d` `cloudPath` ile aynı: kenarlar boyunca dışa bombeli yaylar */
export function cloudPath(box: { x: number; y: number; w: number; h: number }, arc: number) {
  const { x, y, w, h } = box;
  const corners: Pt[] = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
  const parts = [`M${f(x)} ${f(y)}`];
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = corners[i] as Pt;
    const [bx, by] = corners[(i + 1) % 4] as Pt;
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.round(len / (arc * 2)));
    const r = len / n / 2;
    for (let k = 1; k <= n; k++)
      parts.push(
        `A${f(r)} ${f(r)} 0 0 1 ${f(ax + ((bx - ax) * k) / n)} ${f(ay + ((by - ay) * k) / n)}`,
      );
  }
  return `${parts.join(' ')} Z`;
}

/** `@cde/viewer2d` `arrowHead` ile aynı */
function arrowHead(from: Pt, to: Pt, size: number): [Pt, Pt] {
  const ang = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const wing = (d: number): Pt => [
    to[0] - size * Math.cos(ang + d),
    to[1] - size * Math.sin(ang + d),
  ];
  return [wing(Math.PI / 7), wing(-Math.PI / 7)];
}

const ellipsePath = (b: { x: number; y: number; w: number; h: number }) => {
  const rx = b.w / 2;
  const ry = b.h / 2;
  const cx = b.x + rx;
  const cy = b.y + ry;
  return `M${f(cx - rx)} ${f(cy)} A${f(rx)} ${f(ry)} 0 1 0 ${f(cx + rx)} ${f(cy)} A${f(rx)} ${f(ry)} 0 1 0 ${f(cx - rx)} ${f(cy)} Z`;
};
const polyPath = (pts: readonly Pt[], close = false) =>
  `${pts.map((p, i) => `${i ? 'L' : 'M'}${f(p[0])} ${f(p[1])}`).join(' ')}${close ? ' Z' : ''}`;

/** Metni kutu genişliğine sarar (`white-space: pre-wrap; word-break: break-word` gibi) */
export function wrapText(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  const fits = (s: string) => font.widthOfTextAtSize(s, size) <= width;
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      if (fits(line + word)) {
        line += word;
        continue;
      }
      if (line.trim()) out.push(line.trimEnd());
      line = word.trimStart();
      // Tek başına sığmayan kelime harf harf bölünür
      while (line && !fits(line)) {
        let n = line.length - 1;
        while (n > 1 && !fits(line.slice(0, n))) n--;
        out.push(line.slice(0, n));
        line = line.slice(n);
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

/** Görünen sayfa uzayında (y aşağı) SVG yolu çizer; dönüşüm matrisi önceden uygulanmış olmalı */
function drawPath(
  page: PDFPage,
  path: string,
  opts: {
    stroke?: string;
    width?: number;
    fill?: string | null;
    fillOpacity?: number;
    opacity?: number;
  },
) {
  page.drawSvgPath(path, {
    x: 0,
    y: 0,
    ...(opts.stroke
      ? {
          borderColor: hexColor(opts.stroke),
          borderWidth: opts.width ?? 1,
          borderOpacity: opts.opacity ?? 1,
        }
      : {}),
    ...(opts.fill ? { color: hexColor(opts.fill), opacity: opts.fillOpacity ?? 1 } : {}),
  });
}

function drawMarkup(
  page: PDFPage,
  m: ExportMarkup,
  size: { width: number; height: number },
  font: PDFFont,
  bold: PDFFont,
) {
  const pts = m.shape.points.map(([u, v]) => [u * size.width, v * size.height] as const);
  const { style, shape } = m;
  // Görüntüleyicide en az 1 px; baskıda ince çizgi de kalsın
  const sw = Math.max(0.25, style.width);
  const [a, b] = pts as [Pt, Pt];
  const stroke = { stroke: style.stroke, width: sw };
  const fill = { fill: style.fill, fillOpacity: 0.3 };
  switch (shape.kind) {
    case 'pen':
    case 'line':
      drawPath(page, polyPath(pts), stroke);
      return;
    case 'arrow': {
      const [w1, w2] = arrowHead(a, b, Math.max(6, sw * 4));
      drawPath(page, polyPath([a, b]), stroke);
      drawPath(page, polyPath([b, w1, w2], true), { fill: style.stroke, fillOpacity: 1 });
      return;
    }
    case 'rect': {
      const r = boxOf(a, b);
      drawPath(
        page,
        polyPath(
          [
            [r.x, r.y],
            [r.x + r.w, r.y],
            [r.x + r.w, r.y + r.h],
            [r.x, r.y + r.h],
          ],
          true,
        ),
        {
          ...stroke,
          ...fill,
        },
      );
      return;
    }
    case 'ellipse':
      drawPath(page, ellipsePath(boxOf(a, b)), { ...stroke, ...fill });
      return;
    case 'cloud':
      drawPath(page, cloudPath(boxOf(a, b), Math.max(5, sw * 4)), { ...stroke, ...fill });
      return;
    case 'stamp': {
      drawStamp(page, boxOf(a, b), shape.stamp, style.fontSize, font, bold);
      return;
    }
    case 'text': {
      const r = boxOf(a, b);
      drawPath(
        page,
        polyPath(
          [
            [r.x, r.y],
            [r.x + r.w, r.y],
            [r.x + r.w, r.y + r.h],
            [r.x, r.y + r.h],
          ],
          true,
        ),
        {
          ...stroke,
          fill: style.fill ?? '#ffffff',
          fillOpacity: 0.85,
        },
      );
      // Görüntüleyici: iç boşluk 2/4, satır yüksekliği 1,2; taşan kısım kırpılır
      const padX = 4;
      const padY = 2;
      const lh = style.fontSize * 1.2;
      const lines = wrapText(shape.text, font, style.fontSize, Math.max(1, r.w - padX * 2));
      page.pushOperators(
        pushGraphicsState(),
        rectangle(r.x, -(r.y + r.h), r.w, r.h),
        clip(),
        endPath(),
      );
      lines.forEach((line, i) => {
        const top = r.y + padY + lh * i;
        if (top > r.y + r.h) return;
        // Satır kutusu içinde taban çizgisi: yazı tipinin üst/alt payı satıra ortalanır
        const baseline =
          top + (lh - style.fontSize) / 2 + font.heightAtSize(style.fontSize, { descender: false });
        page.drawText(line, {
          x: r.x + padX,
          y: -baseline,
          size: style.fontSize,
          font,
          color: hexColor(style.stroke),
        });
      });
      page.pushOperators(popGraphicsState());
      return;
    }
  }
}

/** Damga (2.10e): görüntüleyicideki gibi çerçeve, beyaz zemin ve hizalı satırlar */
function drawStamp(
  page: PDFPage,
  r: { x: number; y: number; w: number; h: number },
  stamp: StampContent,
  fontSize: number,
  font: PDFFont,
  bold: PDFFont,
) {
  const { color, opacity, borderWidth, corner, align } = stamp.style;
  const rad = corner === 'rounded' ? Math.min(r.w, r.h) * 0.12 : 0;
  const path =
    rad > 0
      ? `M${f(r.x + rad)} ${f(r.y)} L${f(r.x + r.w - rad)} ${f(r.y)} A${f(rad)} ${f(rad)} 0 0 1 ${f(r.x + r.w)} ${f(r.y + rad)} ` +
        `L${f(r.x + r.w)} ${f(r.y + r.h - rad)} A${f(rad)} ${f(rad)} 0 0 1 ${f(r.x + r.w - rad)} ${f(r.y + r.h)} ` +
        `L${f(r.x + rad)} ${f(r.y + r.h)} A${f(rad)} ${f(rad)} 0 0 1 ${f(r.x)} ${f(r.y + r.h - rad)} ` +
        `L${f(r.x)} ${f(r.y + rad)} A${f(rad)} ${f(rad)} 0 0 1 ${f(r.x + rad)} ${f(r.y)} Z`
      : polyPath(
          [
            [r.x, r.y],
            [r.x + r.w, r.y],
            [r.x + r.w, r.y + r.h],
            [r.x, r.y + r.h],
          ],
          true,
        );
  drawPath(page, path, {
    ...(borderWidth > 0 ? { stroke: color, width: borderWidth, opacity } : {}),
    fill: '#ffffff',
    fillOpacity: 0.9 * opacity,
  });
  const [padX, padY] = [8, 6];
  const inner = Math.max(1, r.w - padX * 2);
  page.pushOperators(
    pushGraphicsState(),
    rectangle(r.x, -(r.y + r.h), r.w, r.h),
    clip(),
    endPath(),
  );
  let top = r.y + padY;
  for (const line of stampTextLines(stamp)) {
    const lf = line.bold ? bold : font;
    const size = fontSize * line.scale;
    const lh = size * 1.25;
    for (const t of wrapText(line.text, lf, size, inner)) {
      const w = lf.widthOfTextAtSize(t, size);
      const x =
        align === 'left'
          ? r.x + padX
          : align === 'right'
            ? r.x + r.w - padX - w
            : r.x + (r.w - w) / 2;
      const baseline = top + (lh - size) / 2 + lf.heightAtSize(size, { descender: false });
      page.drawText(t, { x, y: -baseline, size, font: lf, color: hexColor(color), opacity });
      top += lh;
    }
  }
  page.pushOperators(popGraphicsState());
}

function drawPin(
  page: PDFPage,
  pin: ExportPin,
  size: { width: number; height: number },
  font: PDFFont,
) {
  // Görüntüleyicide ekranda 24 px; PDF'te sayfa boyuna göre (A4 ≈ 15 pt, A0 ≈ 48 pt)
  const h = Math.min(48, Math.max(14, Math.min(size.width, size.height) / 40));
  const fontSize = h * 0.46;
  const w = Math.max(h, font.widthOfTextAtSize(pin.label, fontSize) + h * 0.5);
  const sx = pin.x * size.width;
  const sy = pin.y * size.height;
  const [x, y, r] = [sx - w / 2, sy - h, h / 2];
  // Sol alt köşesi sivri damla (görüntüleyicide `border-radius: 12px 12px 12px 0`)
  const path =
    `M${f(x)} ${f(sy)} L${f(x)} ${f(y + r)} A${f(r)} ${f(r)} 0 0 1 ${f(x + r)} ${f(y)} ` +
    `L${f(x + w - r)} ${f(y)} A${f(r)} ${f(r)} 0 0 1 ${f(x + w)} ${f(y + r)} ` +
    `L${f(x + w)} ${f(sy - r)} A${f(r)} ${f(r)} 0 0 1 ${f(x + w - r)} ${f(sy)} Z`;
  const opacity = pin.dimmed ? 0.45 : 1;
  drawPath(page, path, {
    stroke: '#ffffff',
    width: h / 12,
    fill: pin.color,
    fillOpacity: opacity,
    opacity,
  });
  page.drawText(pin.label, {
    x: sx - font.widthOfTextAtSize(pin.label, fontSize) / 2,
    y: -(y + h / 2 + fontSize * 0.35),
    size: fontSize,
    font,
    color: rgb(1, 1, 1),
    opacity,
  });
}

/** Sayfanın pdf.js'in kullandığı görünür kutusu: kırpma kutusu ile medya kutusunun kesişimi */
function pageBox(page: PDFPage): PdfBox {
  const m = page.getMediaBox();
  const c = page.getCropBox();
  return {
    x1: Math.max(m.x, c.x),
    y1: Math.max(m.y, c.y),
    x2: Math.min(m.x + m.width, c.x + c.width),
    y2: Math.min(m.y + m.height, c.y + c.height),
  };
}

export async function exportPdf(
  bytes: Uint8Array,
  markups: readonly ExportMarkup[],
  pins: readonly ExportPin[],
): Promise<Uint8Array> {
  let doc: PDFDocument;
  let pageCount: number;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
    // pdf-lib bozuk dosyayı hata vermeden açabilir (sayfasız ya da kataloğu eksik)
    pageCount = doc.getPageCount();
  } catch (err) {
    const encrypted = err instanceof Error && /encrypt/i.test(err.message);
    throw new PdfExportError(encrypted ? 'Password-protected PDF' : 'Could not read the PDF');
  }
  // İşaretlemeler sessizce kaybolmasın
  if (pageCount === 0) throw new PdfExportError('Could not read the PDF');
  if (markups.length === 0 && pins.length === 0) return bytes;
  doc.registerFontkit(fontkit);
  const [regular, bold] = await loadFonts();
  const font = await doc.embedFont(regular);
  const needsBold = pins.length > 0 || markups.some((m) => m.shape.kind === 'stamp');
  const boldFont = needsBold ? await doc.embedFont(bold) : font;
  const pages = doc.getPages();
  pages.forEach((page, i) => {
    const onPage = markups.filter((m) => m.page === i + 1);
    const pinsOnPage = pins.filter((p) => p.page === i + 1);
    if (!onPage.length && !pinsOnPage.length) return;
    const rotation = normalizeRotation(page.getRotation().angle);
    const box = pageBox(page);
    const size = displaySize(rotation, box);
    const [ma, mb, mc, md, me, mf] = displayMatrix(rotation, box);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(ma, mb, mc, md, me, mf));
    for (const m of onPage) drawMarkup(page, m, size, font, boldFont);
    for (const p of pinsOnPage) drawPin(page, p, size, boldFont);
    page.pushOperators(popGraphicsState());
  });
  return doc.save({ useObjectStreams: true });
}
