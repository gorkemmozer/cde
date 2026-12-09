// Damgalar (dilim 2.10e, ADR 0024; Forma: Work with Stamps). Şablon proje düzeyindedir; yerleştirilen
// damga bir işaretlemedir (`kind: 'stamp'`): içeriği yerleştirme anında çözülüp dondurulur, sonradan
// değişmez, yayımlanmış doğar ve yeni sürüme aktarılmaz.
import { z } from 'zod';
import { atLeast, type FolderLevel } from './permissions.js';

export const STAMP_ELEMENT_TYPES = [
  'company',
  'title',
  'status',
  'comments',
  'approver',
  'legal',
] as const;
export const stampElementTypeSchema = z.enum(STAMP_ELEMENT_TYPES);
export type StampElementType = z.infer<typeof stampElementTypeSchema>;

export const STAMP_ELEMENT_LABELS: Record<StampElementType, string> = {
  company: 'Company name',
  title: 'Stamp title',
  status: 'Approval status',
  comments: 'Comments',
  approver: 'Approver and date',
  legal: 'Legal notice',
};

const text = (max: number) => z.string().trim().max(max);

export const stampElementSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('company') }),
  z.object({ type: z.literal('title'), text: text(100).min(1, 'Stamp title is required') }),
  z.object({
    type: z.literal('status'),
    options: z.array(text(60).min(1)).min(1, 'At least one approval status').max(10),
  }),
  /** Boşsa yerleştirirken doldurulur */
  z.object({ type: z.literal('comments'), text: text(500) }),
  z.object({ type: z.literal('approver') }),
  z.object({ type: z.literal('legal'), text: text(1000) }),
]);
export type StampElement = z.infer<typeof stampElementSchema>;

/** Öğeler sırasıyla; her türden en çok bir tane, başlık zorunlu */
export const stampElementsSchema = z
  .array(stampElementSchema)
  .min(1)
  .max(STAMP_ELEMENT_TYPES.length)
  .refine(
    (els) => new Set(els.map((e) => e.type)).size === els.length,
    'Each element can be used only once',
  )
  .refine((els) => els.some((e) => e.type === 'title'), 'Stamp title is required');

const hex = z.string().regex(/^#[0-9a-f]{6}$/i, 'Colour must be in #rrggbb format');
export const stampStyleSchema = z.object({
  color: hex,
  opacity: z.number().min(0.1).max(1),
  borderWidth: z.number().min(0).max(10),
  corner: z.enum(['square', 'rounded']),
  align: z.enum(['left', 'center', 'right']),
});
export type StampStyle = z.infer<typeof stampStyleSchema>;

export const DEFAULT_STAMP_STYLE: StampStyle = {
  color: '#c92a2a',
  opacity: 1,
  borderWidth: 2,
  corner: 'rounded',
  align: 'center',
};
/** Yeni şablonun öğeleri (Forma varsayılanları) */
export const DEFAULT_STAMP_ELEMENTS: StampElement[] = [
  { type: 'company' },
  { type: 'title', text: 'Review' },
  { type: 'status', options: ['Approved', 'Approved with comments', 'Rejected'] },
  { type: 'comments', text: '' },
];

const templateBody = {
  name: text(100).min(1, 'Template name is required'),
  elements: stampElementsSchema,
  style: stampStyleSchema,
};
export const createStampTemplateSchema = z.object(templateBody);
export type CreateStampTemplateInput = z.infer<typeof createStampTemplateSchema>;
/** Varsayılansız: verilmeyen alan değişmez (ADR 0016 notu) */
export const updateStampTemplateSchema = z
  .object(templateBody)
  .partial()
  .refine((b) => Object.values(b).some((v) => v !== undefined), 'No changes');
export type UpdateStampTemplateInput = z.infer<typeof updateStampTemplateSchema>;

export const stampTemplateSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  elements: z.array(stampElementSchema),
  style: stampStyleSchema,
  createdBy: z.object({ id: z.uuid(), name: z.string() }),
  updatedAt: z.iso.datetime(),
  /** Oluşturan ve proje yöneticisi düzenler/siler (Forma) */
  can: z.object({ edit: z.boolean() }),
});
export type StampTemplate = z.infer<typeof stampTemplateSchema>;

export const stampTemplateListSchema = z.object({
  items: z.array(stampTemplateSchema),
  /** Şablon oluşturabilir mi (Yükle seviyesi olan bir klasör ya da proje yöneticisi) */
  canCreate: z.boolean(),
});
export type StampTemplateList = z.infer<typeof stampTemplateListSchema>;

// --- Yerleştirilmiş damga (dondurulmuş içerik) ---

export const stampLineSchema = z.object({
  type: stampElementTypeSchema,
  value: z.string().max(1000),
});
export type StampLine = z.infer<typeof stampLineSchema>;

export const stampContentSchema = z.object({
  /** Şablonun yerleştirme anındaki adı (bilgi) */
  template: z.string().max(100),
  lines: z.array(stampLineSchema).min(1).max(STAMP_ELEMENT_TYPES.length),
  style: stampStyleSchema,
});
export type StampContent = z.infer<typeof stampContentSchema>;

const point = z.tuple([z.number().finite().min(-1).max(2), z.number().finite().min(-1).max(2)]);
/** Yerleştirme: kutu (sayfa oranı) ve yerleştirenin doldurduğu değerler */
export const placeStampSchema = z.object({
  templateId: z.uuid(),
  page: z.number().int().min(1).max(100_000),
  points: z.tuple([point, point]),
  status: text(60).nullable().default(null),
  comments: text(500).nullable().default(null),
  legal: text(1000).nullable().default(null),
  /** Yerleştirirken değiştirilen stil (Forma: Styles sekmesi); yoksa şablonunki */
  style: stampStyleSchema.nullable().default(null),
});
export type PlaceStampInput = z.input<typeof placeStampSchema>;

/** Damga yazı boyutu (PDF noktası); satırlar buna göre ölçeklenir */
export const STAMP_FONT_SIZE = 10;

export interface StampTextLine {
  text: string;
  bold: boolean;
  /** Yazı boyutu çarpanı */
  scale: number;
}

/** Görüntüleyici ve PDF'te aynı satırlar: boş değerler atlanır */
export function stampTextLines(content: StampContent): StampTextLine[] {
  return content.lines.flatMap((l): StampTextLine[] => {
    const value = l.value.trim();
    if (!value) return [];
    switch (l.type) {
      case 'title':
        return [{ text: value, bold: true, scale: 1.3 }];
      case 'status':
        return [{ text: value, bold: true, scale: 1.1 }];
      case 'comments':
        return [{ text: `Comment: ${value}`, bold: false, scale: 1 }];
      case 'legal':
        return [{ text: value, bold: false, scale: 0.8 }];
      default:
        return [{ text: value, bold: false, scale: 0.9 }];
    }
  });
}

/** Damgadaki tarih saat dilimi (sunucu UTC çalışsa da Türkiye saati yazılır) */
export const STAMP_TIME_ZONE = 'Europe/Istanbul';

/** "Ali Veli · 04/12/2026 14:05" (arayüz dili, ADR 0031) */
export function approverLine(name: string, at: Date, timeZone = STAMP_TIME_ZONE) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('tr-TR', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return `${name} · ${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

/**
 * Damganın yaklaşık boyutu (PDF noktası): satır uzunluğuna göre genişlik (140–320), sarılan
 * satırlarla yükseklik. Yerleştirirken kutu bu boyutla kurulur; sonra taşınabilir.
 */
export function stampBoxSize(content: StampContent, fontSize = STAMP_FONT_SIZE) {
  const lines = stampTextLines(content);
  const charW = (l: StampTextLine) => fontSize * l.scale * (l.bold ? 0.6 : 0.55);
  const padX = 8;
  const padY = 6;
  const longest = Math.max(0, ...lines.map((l) => l.text.length * charW(l)));
  const width = Math.min(320, Math.max(140, longest + padX * 2));
  const inner = width - padX * 2;
  const height =
    padY * 2 +
    lines.reduce(
      (h, l) =>
        h + Math.max(1, Math.ceil((l.text.length * charW(l)) / inner)) * fontSize * l.scale * 1.25,
      0,
    );
  return { width, height: Math.max(height, fontSize * 2) };
}

/** Damga yerleştirme ve şablon oluşturma: Oluştur + Yükle seviyesi ve üstü (Forma "Create") */
export const canPlaceStamp = (level: FolderLevel | null | undefined) =>
  !!level && atLeast(level, 'upload');
