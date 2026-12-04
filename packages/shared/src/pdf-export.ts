// İşaretlemeli PDF dışa aktarma (dilim 2.10d, ADR 0023; Forma: Export Files).
import { z } from 'zod';
import { nameAttributeSchema, nameDelimiterSchema, NAME_ATTRIBUTE_LIMIT } from './file-download.js';
import type { IssueStatus } from './issues.js';

/** Tek dışa aktarmada en çok dosya; dosya başına ve toplam boyut (PDF bellekte işlenir) */
export const PDF_EXPORT_LIMITS = {
  files: 50,
  fileBytes: 200 * 1024 ** 2,
  totalBytes: 1024 ** 3,
} as const;

export const pdfExportOptionsSchema = z.object({
  /** Yayımlanmış işaretlemeler (herkesin gördüğü) */
  publishedMarkups: z.boolean(),
  /** Kişinin kendi yayımlanmamış işaretlemeleri (başkasınınki hiç görünmez) */
  unpublishedMarkups: z.boolean(),
  /** Kişinin görebildiği yayımlanmış Issue pinleri */
  publishedIssues: z.boolean(),
  /** Kişinin görebildiği taslak Issue pinleri */
  unpublishedIssues: z.boolean(),
});
export type PdfExportOptions = z.infer<typeof pdfExportOptionsSchema>;

export const PDF_EXPORT_OPTION_LABELS: Record<keyof PdfExportOptions, string> = {
  publishedMarkups: 'Yayımlanmış işaretlemeler',
  unpublishedMarkups: 'Yayımlanmamış işaretlemelerim',
  publishedIssues: 'Yayımlanmış Issue pinleri',
  unpublishedIssues: 'Taslak Issue pinleri',
};

export const createPdfExportSchema = z.object({
  documentIds: z.array(z.uuid()).min(1).max(PDF_EXPORT_LIMITS.files),
  options: pdfExportOptionsSchema,
  nameAttributes: z.array(nameAttributeSchema).max(NAME_ATTRIBUTE_LIMIT).default([]),
  delimiter: nameDelimiterSchema.default('_'),
});
export type CreatePdfExportInput = z.input<typeof createPdfExportSchema>;

/** Pin renkleri (görüntüleyicide ve dışa aktarılan PDF'te aynı) */
export const ISSUE_PIN_COLORS: Record<IssueStatus, string> = {
  draft: '#868e96',
  open: '#228be6',
  pending: '#f59f00',
  in_progress: '#15aabf',
  completed: '#12b886',
  in_review: '#7950f2',
  not_approved: '#fa5252',
  disputed: '#fd7e14',
  closed: '#40c057',
};

/** PDF sayfa kutusu (kullanıcı birimi, sol alt köken) */
export interface PdfBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
export type PageRotation = 0 | 90 | 180 | 270;

export const normalizeRotation = (deg: number): PageRotation =>
  ((((Math.round(deg / 90) * 90) % 360) + 360) % 360) as PageRotation;

/** Sayfanın görünen boyutu (`/Rotate` uygulanmış; işaretleme ve pin oranları bu yöndedir) */
export function displaySize(rotation: PageRotation, box: PdfBox) {
  const w = box.x2 - box.x1;
  const h = box.y2 - box.y1;
  return rotation % 180 === 0 ? { width: w, height: h } : { width: h, height: w };
}

/**
 * Görünen sayfadaki noktayı (sol üst köken, y aşağı, ölçek 1) PDF kullanıcı birimine çevirir; pdf.js
 * görünümüyle aynı (sayfa saat yönünde `rotation` derece döndürülmüş gösterilir).
 */
export function displayToPdf(
  rotation: PageRotation,
  box: PdfBox,
  [dx, dy]: readonly [number, number],
) {
  switch (rotation) {
    case 0:
      return [box.x1 + dx, box.y2 - dy] as const;
    case 90:
      return [box.x1 + dy, box.y1 + dx] as const;
    case 180:
      return [box.x2 - dx, box.y1 + dy] as const;
    case 270:
      return [box.x2 - dy, box.y2 - dx] as const;
  }
}

/**
 * Görünen sayfa uzayından (x sağa, y **yukarı**; SVG yolunun y'si ters çevrilmiş hali) PDF kullanıcı
 * birimine dönüşüm matrisi `[a, b, c, d, e, f]`: (p, q) → (a·p + c·q + e, b·p + d·q + f).
 * pdf-lib `drawSvgPath` y'yi ters çevirdiği için bu matrisle SVG koordinatları doğrudan çizilir.
 */
export function displayMatrix(rotation: PageRotation, box: PdfBox) {
  switch (rotation) {
    case 0:
      return [1, 0, 0, 1, box.x1, box.y2] as const;
    case 90:
      return [0, 1, -1, 0, box.x1, box.y1] as const;
    case 180:
      return [-1, 0, 0, -1, box.x2, box.y1] as const;
    case 270:
      return [0, -1, 1, 0, box.x2, box.y2] as const;
  }
}
