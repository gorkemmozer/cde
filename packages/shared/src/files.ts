import { z } from 'zod';

const MiB = 1024 * 1024;

/** Yüklenebilecek en büyük dosya (20 GiB). */
export const MAX_UPLOAD_BYTES = 20 * 1024 * MiB;
/** S3 multipart: parça en az 5 MiB, en fazla 10.000 parça. */
const MIN_PART = 16 * MiB;
const MAX_PARTS = 10_000;

/** Dosya boyutuna göre parça boyutu: 16 MiB'den başlar, parça sayısı 10.000'i aşmayacak şekilde büyür. */
export function partSizeFor(sizeBytes: number): number {
  const needed = Math.ceil(sizeBytes / MAX_PARTS);
  return Math.max(MIN_PART, Math.ceil(needed / MiB) * MiB);
}

export function partCountFor(sizeBytes: number): number {
  return Math.max(1, Math.ceil(sizeBytes / partSizeFor(sizeBytes)));
}

export const fileNameSchema = z
  .string()
  .trim()
  .min(1, 'File name cannot be empty')
  .max(255, 'File name can be at most 255 characters')
  // Kontrol karakterleri (NUL, satır sonu…) bilerek reddedilir: S3 anahtarı ve indirme başlığında sorun çıkarır
  // eslint-disable-next-line no-control-regex
  .regex(/^[^/\\:*?"<>|\u0000-\u001f]+$/, 'A file name cannot contain / \\ : * ? " < > |')
  .refine((n) => n !== '.' && n !== '..', 'Invalid file name');

/** Dosya adının küçük harf uzantısı (yoksa '') */
export function fileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot <= 0 ? '' : fileName.slice(dot + 1).toLowerCase();
}

/**
 * Saklanan ve sunulan içerik türü uzantıdan belirlenir; istemcinin bildirdiği tür kullanılmaz.
 * HTML, SVG, XML, JS gibi tarayıcıda çalışabilecek türler bilerek listede yok (stored XSS):
 * bunlar `application/octet-stream` olur.
 */
const CONTENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  ifc: 'application/x-step',
  dwg: 'image/vnd.dwg',
  dxf: 'image/vnd.dxf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  zip: 'application/zip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
export const OCTET_STREAM = 'application/octet-stream';

export function contentTypeFor(fileName: string): string {
  return CONTENT_TYPES[fileExtension(fileName)] ?? OCTET_STREAM;
}

/**
 * Orijinali tarayıcıda görüntülenebilen tür (`GET /versions/:id/view-url`). Yalnızca PDF:
 * "Yalnızca görüntüle" seviyesinde diğer türlerin baytları verilmez (ADR 0010 ek, 1.8a).
 * 3B modeller orijinal değil türev (Fragments) üzerinden görüntülenir.
 */
export function isBrowserViewable(fileName: string): boolean {
  return fileExtension(fileName) === 'pdf';
}

export const derivativeKindSchema = z.enum(['fragments', 'gltf', 'vectors', 'thumbnail']);
export type DerivativeKind = z.infer<typeof derivativeKindSchema>;
export const derivativeStatusSchema = z.enum(['pending', 'processing', 'ready', 'failed']);
export type DerivativeStatus = z.infer<typeof derivativeStatusSchema>;

/**
 * Bir dosya için üretilecek web türevleri. Yalnızca işleyicisi olan türler döner;
 * DWG (vectors) ve SKP (gltf) Faz 2'de eklenecek.
 */
export function derivativeKindsFor(fileName: string): DerivativeKind[] {
  if (fileExtension(fileName) === 'ifc') return ['fragments'];
  return [];
}

// --- Yükleme akışı ---

export const startUploadSchema = z.object({
  fileName: fileNameSchema,
  sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES, 'A file can be at most 20 GB'),
  /** Yok sayılır: tür sunucuda uzantıdan belirlenir (`contentTypeFor`). Eski istemciler için kabul edilir. */
  contentType: z.string().trim().max(200).optional(),
});
export type StartUploadInput = z.input<typeof startUploadSchema>;

export const uploadSessionSchema = z.object({
  uploadId: z.uuid(),
  partSize: z.number().int(),
  partCount: z.number().int(),
  /** Aynı adla bir doküman varsa bu yükleme onun yeni sürümü olur */
  existingDocumentId: z.uuid().nullable(),
});
export type UploadSession = z.infer<typeof uploadSessionSchema>;

export const partUrlsRequestSchema = z.object({
  partNumbers: z.array(z.number().int().min(1).max(MAX_PARTS)).min(1).max(100),
});
export const partUrlsSchema = z.object({
  parts: z.array(z.object({ partNumber: z.number().int(), url: z.url() })),
});

export const completeUploadSchema = z.object({
  parts: z.array(z.object({ partNumber: z.number().int().min(1), etag: z.string().min(1) })).min(1),
});

// --- Doküman ve sürümler ---

export const versionSchema = z.object({
  id: z.uuid(),
  number: z.number().int(),
  sizeBytes: z.number().int(),
  contentType: z.string(),
  uploadedBy: z.object({ id: z.uuid(), name: z.string() }),
  createdAt: z.iso.datetime(),
  derivatives: z.array(z.object({ kind: derivativeKindSchema, status: derivativeStatusSchema })),
  /** "Önceki sürümü güncel yap" ile oluştuysa kaynak sürüm numarası */
  restoredFromNumber: z.number().int().nullable(),
});
export type Version = z.infer<typeof versionSchema>;

export const documentSchema = z.object({
  id: z.uuid(),
  folderId: z.uuid(),
  name: z.string(),
  createdById: z.uuid(),
  lock: z
    .object({ by: z.object({ id: z.uuid(), name: z.string() }), at: z.iso.datetime() })
    .nullable(),
  versionCount: z.number().int(),
  latestVersion: versionSchema,
  /** Güncel sürümün öznitelik değerleri (2.10a): öznitelik kimliği → değer */
  attributes: z.record(z.string(), z.string()),
});
export type DocumentItem = z.infer<typeof documentSchema>;

// --- Dosya işlemleri (ADR 0011) ---

export const renameDocumentSchema = z.object({ name: fileNameSchema });
export const moveSchema = z.object({ targetFolderId: z.uuid() });
export const lockSchema = z.object({ locked: z.boolean() });

const deletedBy = {
  deletedAt: z.iso.datetime(),
  deletedBy: z.object({ id: z.uuid(), name: z.string() }).nullable(),
};
/** Klasörün "Silinenler" listesi: doğrudan bu klasörden silinmiş öğeler */
export const trashSchema = z.object({
  folders: z.array(z.object({ id: z.uuid(), name: z.string(), ...deletedBy })),
  documents: z.array(documentSchema.extend(deletedBy)),
});
export type Trash = z.infer<typeof trashSchema>;

export const documentVersionsSchema = z.object({
  document: z.object({ id: z.uuid(), name: z.string(), folderId: z.uuid() }),
  versions: z.array(versionSchema),
});

/** Tek sürüm ve belgesi (dilim 2.9: karşılaştırma, görüntüleyici başlığı) */
export const versionInfoSchema = z.object({
  document: z.object({ id: z.uuid(), name: z.string(), folderId: z.uuid() }),
  version: z.object({ id: z.uuid(), number: z.number().int(), createdAt: z.iso.datetime() }),
  /** Belgenin sürüm sayısı (karşılaştırılacak önceki sürüm var mı) */
  versionCount: z.number().int(),
});
export type VersionInfo = z.infer<typeof versionInfoSchema>;

export const downloadUrlSchema = z.object({ url: z.url(), expiresInSeconds: z.number().int() });
