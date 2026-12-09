import { z } from 'zod';
import { atLeast, type FolderLevel } from './permissions.js';
import { stampContentSchema } from './stamps.js';

/**
 * 2B işaretlemeler (dilim 2.5). Geometri, Issue pinleri gibi sayfanın kendi yönünde (PDF
 * `/Rotate` uygulanmış, kullanıcı döndürmesi yok) 0–1 sayfa oranıyla saklanır.
 */
export const MARKUP_KINDS = [
  'pen',
  'line',
  'arrow',
  'rect',
  'ellipse',
  'cloud',
  'text',
  'stamp',
] as const;
export const markupKindSchema = z.enum(MARKUP_KINDS);
export type MarkupKind = z.infer<typeof markupKindSchema>;

export const MARKUP_KIND_LABELS: Record<MarkupKind, string> = {
  pen: 'Pen',
  line: 'Line',
  arrow: 'Arrow',
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  cloud: 'Cloud',
  text: 'Text',
  stamp: 'Stamp',
};

/** Sayfa oranı; sayfa dışına biraz taşmaya izin verilir (kenardaki çizimler) */
const coord = z.number().finite().min(-1).max(2);
const point = z.tuple([coord, coord]);

export const MAX_MARKUP_POINTS = 2000;
export const MAX_MARKUP_TEXT = 2000;

export const markupShapeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('pen'), points: z.array(point).min(2).max(MAX_MARKUP_POINTS) }),
  z.object({
    kind: z.enum(['line', 'arrow', 'rect', 'ellipse', 'cloud']),
    points: z.array(point).length(2),
  }),
  z.object({
    kind: z.literal('text'),
    points: z.array(point).length(2),
    text: z.string().trim().min(1, 'Text cannot be empty').max(MAX_MARKUP_TEXT),
  }),
  /** Damga (2.10e): yalnızca `POST /versions/:id/stamps` ile oluşur, içeriği değişmez */
  z.object({
    kind: z.literal('stamp'),
    points: z.array(point).length(2),
    stamp: stampContentSchema,
  }),
]);
export type MarkupShape = z.infer<typeof markupShapeSchema>;

const hex = z.string().regex(/^#[0-9a-f]{6}$/i, 'Colour must be in #rrggbb format');
/**
 * Kalınlık ve yazı boyutu PDF noktası (1/72 inç, ölçek 1) cinsinden: yakınlaştırmayla büyür.
 * Araç çubuğundaki değer ekran pikselidir; çizim anındaki ölçeğe bölünerek saklanır (büyük
 * paftada sığdırılmış görünümde nokta değeri büyük olur).
 */
export const markupStyleSchema = z.object({
  stroke: hex,
  width: z.number().min(0.05).max(500),
  fill: hex.nullable(),
  fontSize: z.number().min(0.5).max(2000),
});
export type MarkupStyle = z.infer<typeof markupStyleSchema>;

export const DEFAULT_MARKUP_STYLE: MarkupStyle = {
  stroke: '#e03131',
  width: 2,
  fill: null,
  fontSize: 14,
};

export const createMarkupSchema = z.object({
  page: z.number().int().min(1).max(100_000),
  shape: markupShapeSchema,
  style: markupStyleSchema,
});
export type CreateMarkupInput = z.infer<typeof createMarkupSchema>;

export const updateMarkupSchema = z
  .object({
    shape: markupShapeSchema.optional(),
    style: markupStyleSchema.optional(),
    published: z.boolean().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), 'No changes');
export type UpdateMarkupInput = z.infer<typeof updateMarkupSchema>;

export const markupSchema = z.object({
  id: z.uuid(),
  versionId: z.uuid(),
  page: z.number().int(),
  shape: markupShapeSchema,
  style: markupStyleSchema,
  published: z.boolean(),
  /** Bağlı Issue (dilim 2.5b); yalnızca kişi o Issue'yu görebiliyorsa */
  issue: z.object({ id: z.uuid(), number: z.number().int(), title: z.string() }).nullable(),
  createdBy: z.object({ id: z.uuid(), name: z.string() }),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  can: z.object({
    edit: z.boolean(),
    delete: z.boolean(),
    publish: z.boolean(),
    unpublish: z.boolean(),
  }),
});
export type Markup = z.infer<typeof markupSchema>;

export const markupListSchema = z.object({
  items: z.array(markupSchema),
  canCreate: z.boolean(),
  /** Damga yerleştirebilir mi (2.10e) */
  canStamp: z.boolean(),
});
export type MarkupList = z.infer<typeof markupListSchema>;

export type MarkupAction = 'view' | 'edit' | 'delete' | 'publish' | 'unpublish';

/**
 * İşaretleme yetkisi (Forma "Markups Permissions" eşlemesi, klasör seviyesiyle):
 * - view: kendi işaretlemesini oluşturur/düzenler/siler, yayımlanmışları görür
 * - upload ("Create"): kendisininkini yayımlar/yayımdan kaldırır, yayımlanmış kendi işaretlemesini düzenler
 * - edit/manage: yayımlanmış herhangi birini düzenler, siler, yayımdan kaldırır
 * Yayımlanmamış işaretlemeyi oluşturandan başkası görmez (yönetici dahil).
 */
export function canMarkup(
  level: FolderLevel | null | undefined,
  markup: { published: boolean; mine: boolean },
  action: MarkupAction,
): boolean {
  if (!level || !atLeast(level, 'view')) return false;
  const { published, mine } = markup;
  if (!mine && !published) return false;
  switch (action) {
    case 'view':
      return true;
    case 'edit':
      if (!mine) return atLeast(level, 'edit');
      return published ? atLeast(level, 'upload') : true;
    case 'delete':
      return mine || atLeast(level, 'edit');
    case 'publish':
      return mine && !published && atLeast(level, 'upload');
    case 'unpublish':
      return published && (mine ? atLeast(level, 'upload') : atLeast(level, 'edit'));
  }
}

/**
 * İşaretlemeden açılan Issue'nun pin noktası (sayfa oranı): kutularda üst kenarın ortası, okta uç,
 * çizgide orta nokta, kalemde ilk nokta.
 */
export function markupAnchor(shape: MarkupShape): [number, number] {
  const pts = shape.points;
  const [a, b] = [pts[0], pts[pts.length - 1]] as [[number, number], [number, number]];
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const at = (x: number, y: number): [number, number] => [clamp(x), clamp(y)];
  switch (shape.kind) {
    case 'arrow':
      return at(b[0], b[1]);
    case 'line':
      return at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    case 'pen':
      return at(a[0], a[1]);
    default:
      return at((a[0] + b[0]) / 2, Math.min(a[1], b[1]));
  }
}

export const canCreateMarkup = (level: FolderLevel | null | undefined) =>
  !!level && atLeast(level, 'view');
