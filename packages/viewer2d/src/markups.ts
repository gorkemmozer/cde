/**
 * 2B işaretleme geometrisi (dilim 2.5a). Saklanan noktalar sayfa oranıdır (0–1, döndürmesiz);
 * buradaki yardımcılar ekran pikselinde çalışır, dönüşümü görüntüleyici yapar.
 */
export type MarkupKind = 'pen' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'cloud' | 'text' | 'stamp';
export type Pt = [number, number];

/** Damga görünümü (2.10e): satırlar ve stil çağıran tarafta hazırlanır (`stampTextLines`) */
export interface StampView2d {
  lines: { text: string; bold: boolean; scale: number }[];
  style: {
    color: string;
    opacity: number;
    borderWidth: number;
    corner: 'square' | 'rounded';
    align: 'left' | 'center' | 'right';
  };
}

export interface MarkupShape2d {
  kind: MarkupKind;
  points: Pt[];
  text?: string;
  /** Yalnızca `stamp`: görünüm (içerik değişmez; taşınınca yalnızca noktalar değişir) */
  stampView?: StampView2d;
}

/** Kalınlık ve yazı boyutu PDF noktası (ölçek 1); ekranda görünüm ölçeğiyle çarpılır */
export interface MarkupStyle2d {
  stroke: string;
  width: number;
  fill: string | null;
  fontSize: number;
}

export interface Markup2d {
  id: string;
  page: number;
  shape: MarkupShape2d;
  style: MarkupStyle2d;
  /** Taşınabilir/boyutlandırılabilir mi */
  editable: boolean;
  /** Erişilebilir ad (ör. "Dikdörtgen – Ali") */
  title?: string;
}

/** null: işaretleme etkileşimi yok (sürükleme kaydırır); 'select': seç/taşı; diğerleri: çiz */
export type MarkupTool = MarkupKind | 'select' | null;

/** Kutu biçimli türler: iki nokta karşılıklı köşelerdir */
export const BOX_KINDS: readonly MarkupKind[] = ['rect', 'ellipse', 'cloud', 'text', 'stamp'];

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function boxOf(a: Pt, b: Pt): Box {
  return {
    x: Math.min(a[0], b[0]),
    y: Math.min(a[1], b[1]),
    w: Math.abs(a[0] - b[0]),
    h: Math.abs(a[1] - b[1]),
  };
}

export const MAX_PEN_POINTS = 2000;

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Araç çubuğundaki kalınlık/yazı boyutu ekran pikselidir: çizildiği andaki görünümde seçildiği gibi
 * görünür, sonra sayfayla birlikte ölçeklenir. Saklamak için sayfa noktasına çevrilir.
 */
export function styleForScale(style: MarkupStyle2d, scale: number): MarkupStyle2d {
  return { ...style, width: round3(style.width / scale), fontSize: round3(style.fontSize / scale) };
}

export function bounds(points: Pt[]): Box {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/**
 * Revizyon bulutu: kutunun kenarları boyunca dışa taşan yaylar. Saat yönünde dolaşılır; SVG'de
 * (y aşağı) `sweep=1` yayı yönün soluna, yani kutunun dışına bombeler.
 */
export function cloudPath(box: Box, arc: number): string {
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
    for (let k = 1; k <= n; k++) {
      const px = ax + ((bx - ax) * k) / n;
      const py = ay + ((by - ay) * k) / n;
      parts.push(`A${f(r)} ${f(r)} 0 0 1 ${f(px)} ${f(py)}`);
    }
  }
  return `${parts.join(' ')} Z`;
}

/** Ok başı: uçtan geriye `size` boyunda iki kanat noktası */
export function arrowHead(from: Pt, to: Pt, size: number): [Pt, Pt] {
  const ang = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const wing = (d: number): Pt => [
    to[0] - size * Math.cos(ang + d),
    to[1] - size * Math.sin(ang + d),
  ];
  return [wing(Math.PI / 7), wing(-Math.PI / 7)];
}

/** Tutamaçlar: çizgi/ok uçları; kutu türlerinde dört köşe (sol üstten saat yönünde); kalemde yok */
export function handles(shape: { kind: MarkupKind; points: Pt[] }): Pt[] {
  // Damga boyutlandırılmaz (içerik kırpılırdı), yalnızca taşınır
  if (shape.kind === 'pen' || shape.kind === 'stamp') return [];
  const [a, b] = shape.points as [Pt, Pt];
  if (!BOX_KINDS.includes(shape.kind)) return [a, b];
  const { x, y, w, h } = boxOf(a, b);
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
}

/** Tutamaç sürüklenince yeni noktalar (kutuda karşı köşe sabit kalır) */
export function dragHandle(shape: { kind: MarkupKind; points: Pt[] }, index: number, to: Pt): Pt[] {
  if (shape.kind === 'pen' || shape.kind === 'stamp') return shape.points;
  if (!BOX_KINDS.includes(shape.kind)) {
    const pts = [...shape.points] as Pt[];
    pts[index] = to;
    return pts;
  }
  const corners = handles(shape);
  const opposite = corners[(index + 2) % 4] as Pt;
  return [opposite, to];
}

export const translate = (points: Pt[], dx: number, dy: number): Pt[] =>
  points.map(([x, y]) => [x + dx, y + dy]);

/**
 * Kalem izini seyreltir: art arda `minStep`'ten yakın noktaları atar, en fazla `max` nokta bırakır
 * (son nokta korunur).
 */
export function thinPath(points: Pt[], minStep: number, max: number): Pt[] {
  if (points.length <= 2) return points;
  const out: Pt[] = [points[0] as Pt];
  for (const p of points.slice(1, -1)) {
    const last = out[out.length - 1] as Pt;
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= minStep) out.push(p);
  }
  out.push(points[points.length - 1] as Pt);
  if (out.length <= max) return out;
  const step = (out.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => out[Math.round(i * step)] as Pt);
}

const f = (n: number) => String(Math.round(n * 100) / 100);
