import { z } from 'zod';
import type { IssuePriority, IssueStatus } from './issues.js';
import { issuePrioritySchema } from './issues.js';

/**
 * BCF (BIM Collaboration Format) içe/dışa aktarma – dilim 2.7, ADR 0018. Desteklenen sürümler 2.1
 * (Revit, Forma, çoğu araç) ve 3.0.
 *
 * Koordinatlar: BCF, IFC dünya koordinatlarını (metre, Z yukarı) kullanır. Görüntüleyici (That Open
 * Fragments) Y yukarıdır ve modeli ötelenmiş taşır: `görüntüleyici = webIfc + c`, `webIfc = (X, Z,
 * −Y)`; `c` modelin `getCoordinates()` ilk üç değeri (türev `meta.coordinates`). Örnek modellerde
 * eleman yerleşimiyle doğrulandı (roadmap §5.32).
 */

export const BCF_VERSIONS = ['2.1', '3.0'] as const;
export const bcfVersionSchema = z.enum(BCF_VERSIONS);
export type BcfVersion = z.infer<typeof bcfVersionSchema>;
/** Forma ile aynı sınırlar */
export const BCF_EXPORT_LIMIT = 250;
export const BCF_IMPORT_LIMIT = 100;
/** İçe aktarılan BCF dosyasının en büyük boyutu (ekler dahil) */
export const BCF_MAX_BYTES = 50 * 1024 * 1024;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

const shift = (coordinates: readonly number[]) => ({
  x: coordinates[0] ?? 0,
  y: coordinates[1] ?? 0,
  z: coordinates[2] ?? 0,
});

/** Görüntüleyici noktası → IFC dünya noktası (m, Z yukarı) */
export function viewerToIfc(p: Vec3, coordinates: readonly number[]): Vec3 {
  const c = shift(coordinates);
  const w = { x: p.x - c.x, y: p.y - c.y, z: p.z - c.z };
  return { x: w.x, y: -w.z, z: w.y };
}

/** IFC dünya noktası → görüntüleyici noktası */
export function ifcToViewer(p: Vec3, coordinates: readonly number[]): Vec3 {
  const c = shift(coordinates);
  return { x: p.x + c.x, y: p.z + c.y, z: -p.y + c.z };
}

/** Yön (öteleme yok) */
export const viewerDirToIfc = (d: Vec3): Vec3 => ({ x: d.x, y: -d.z, z: d.y });
export const ifcDirToViewer = (d: Vec3): Vec3 => ({ x: d.x, y: d.z, z: -d.y });

const normalize = (v: Vec3): Vec3 => {
  const n = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / n, y: v.y / n, z: v.z / n };
};

/**
 * Görüntüleyici kamerası (konum + hedef) → BCF perspektif kamerası. Yukarı vektör, bakış yönüne dik
 * ve IFC Z eksenine en yakın olandır (BCF yön vektörleri birim uzunlukta).
 */
export function cameraToBcf(
  camera: { position: Vec3; target: Vec3 },
  coordinates: readonly number[],
) {
  const position = viewerToIfc(camera.position, coordinates);
  const target = viewerToIfc(camera.target, coordinates);
  const direction = normalize({
    x: target.x - position.x,
    y: target.y - position.y,
    z: target.z - position.z,
  });
  // up = z − (z·d)d; dik bakışta (d ≈ ±z) Y ekseni
  const dz = direction.z;
  const up =
    Math.abs(dz) > 0.999
      ? { x: 0, y: 1, z: 0 }
      : normalize({ x: -dz * direction.x, y: -dz * direction.y, z: 1 - dz * dz });
  return {
    position,
    direction,
    up,
    distance: Math.hypot(target.x - position.x, target.y - position.y, target.z - position.z),
  };
}

/** BCF kamerası → görüntüleyici kamerası; hedef, bakış yönünde `distance` metre ileride */
export function cameraFromBcf(
  camera: { position: Vec3; direction: Vec3 },
  coordinates: readonly number[],
  distance = 10,
) {
  const d = normalize(camera.direction);
  const target = {
    x: camera.position.x + d.x * distance,
    y: camera.position.y + d.y * distance,
    z: camera.position.z + d.z * distance,
  };
  return {
    position: ifcToViewer(camera.position, coordinates),
    target: ifcToViewer(target, coordinates),
  };
}

// --- Alan eşlemeleri ---

/** Dışa aktarmada durum adları (İngilizce; Revit/Forma bu adları tanır) */
export const BCF_STATUS_NAMES: Record<IssueStatus, string> = {
  draft: 'Draft',
  open: 'Open',
  pending: 'Pending',
  in_progress: 'In Progress',
  completed: 'Completed',
  in_review: 'In Review',
  not_approved: 'Not Approved',
  disputed: 'Disputed',
  closed: 'Closed',
};
/** İçe aktarmada yalnızca "kapalı" anlamındakiler kapalı, diğerleri açık (Forma) */
export const bcfStatusToIssue = (s: string | undefined): 'open' | 'closed' =>
  /^(closed|close|resolved|done|kapal[ıi]|çözüldü)$/i.test((s ?? '').trim()) ? 'closed' : 'open';

export const BCF_PRIORITY_NAMES: Record<IssuePriority, string> = {
  low: 'Low',
  medium: 'Normal',
  high: 'High',
  critical: 'Critical',
};
export function bcfPriorityToIssue(p: string | undefined): IssuePriority | null {
  const v = (p ?? '').trim().toLowerCase();
  if (!v) return null;
  if (/^(low|minor|düşük|dusuk)$/.test(v)) return 'low';
  if (/^(normal|medium|orta)$/.test(v)) return 'medium';
  if (/^(high|major|yüksek|yuksek)$/.test(v)) return 'high';
  if (/^(critical|blocker|kritik)$/.test(v)) return 'critical';
  return null;
}

// --- İçe aktarma API şemaları ---

const vec3Schema = z.object({ x: z.number(), y: z.number(), z: z.number() });

/** Dosyadan okunan konu (önizleme) */
export const bcfTopicPreviewSchema = z.object({
  guid: z.uuid(),
  title: z.string(),
  status: z.enum(['open', 'closed']),
  priority: issuePrioritySchema.nullable(),
  /** Seçili elemanın IFC GUID'i (ilk bakış noktası) */
  elementGuid: z.string().nullable(),
  /** İlk bakış noktasının kamerası (IFC dünya koordinatı) */
  camera: z.object({ position: vec3Schema, direction: vec3Schema }).nullable(),
  comments: z.number().int(),
  attachments: z.number().int(),
  /** Bu projede eşleşen Issue (yeniden içe aktarma: güncellenir) */
  existing: z.object({ id: z.uuid(), number: z.number().int(), deleted: z.boolean() }).nullable(),
  /** Bu konuyu engelleyen hata (Türkçe); varsa içe aktarılmaz */
  error: z.string().nullable(),
});
export type BcfTopicPreview = z.infer<typeof bcfTopicPreviewSchema>;
export const bcfPreviewSchema = z.object({
  version: z.string(),
  topics: z.array(bcfTopicPreviewSchema),
  /** Dosya düzeyindeki hata (konu yok, sürüm desteklenmiyor…) */
  errors: z.array(z.string()),
});
export type BcfPreview = z.infer<typeof bcfPreviewSchema>;

const base64 = z
  .string()
  .max(Math.ceil((BCF_MAX_BYTES * 4) / 3) + 4, 'BCF dosyası çok büyük')
  .regex(/^[A-Za-z0-9+/]*={0,2}$/, 'Geçersiz dosya içeriği');
export const bcfPreviewRequestSchema = z.object({ file: base64 });

/** Konunun görüntüleyicide hesaplanan yerleşimi (görüntüleyici koordinatı) */
export const bcfPlacementSchema = z.object({
  point: vec3Schema,
  camera: z.object({ position: vec3Schema, target: vec3Schema }),
  guid: z.string().max(64).nullable(),
});
export const bcfImportRequestSchema = z.object({
  file: base64,
  /** Yeni Issue'ların tipi (Forma: varsayılan tip); yalnızca güncelleme varsa gerekmez */
  typeId: z.uuid().nullable().default(null),
  /** E-postası üye ile eşleşmeyen konulara atanacak (isteğe bağlı) */
  assignee: z
    .object({ principalType: z.enum(['member', 'role', 'company']), principalId: z.uuid() })
    .nullable()
    .default(null),
  /** Konu kimliği → yerleşim; verilmeyen konu yerleşimsiz açılır */
  placements: z.record(z.uuid(), bcfPlacementSchema).default({}),
  /** İçe aktarılacak konular (önizlemede seçilenler) */
  topics: z.array(z.uuid()).min(1).max(BCF_IMPORT_LIMIT),
});
export type BcfImportRequest = z.input<typeof bcfImportRequestSchema>;
export const bcfImportResultSchema = z.object({
  created: z.array(z.uuid()),
  updated: z.array(z.uuid()),
  failed: z.array(z.object({ guid: z.uuid(), message: z.string() })),
});
export type BcfImportResult = z.infer<typeof bcfImportResultSchema>;
