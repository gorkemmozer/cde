// Toplu indirme (ZIP) ve dosya adına öznitelik ekleme (dilim 2.10c, ADR 0022; Forma: Download Source
// Files).
import { z } from 'zod';

/** Tek ZIP'te en çok dosya ve toplam boyut */
export const ZIP_LIMITS = { files: 1000, bytes: 10 * 1024 ** 3 } as const;
/** İndirme bağlantısının geçerlilik süresi (tek kullanımlık) */
export const ZIP_TICKET_TTL_SECONDS = 300;
/** Dosya adına eklenebilecek en çok öznitelik (Forma) */
export const NAME_ATTRIBUTE_LIMIT = 5;

export const NAME_DELIMITERS = ['_', '-', '.'] as const;
export const nameDelimiterSchema = z.enum(NAME_DELIMITERS);
export type NameDelimiter = z.infer<typeof nameDelimiterSchema>;
export const NAME_DELIMITER_LABELS: Record<NameDelimiter, string> = {
  _: 'Alt çizgi (_)',
  '-': 'Tire (-)',
  '.': 'Nokta (.)',
};

export const SYSTEM_NAME_ATTRIBUTES = ['version', 'updatedAt', 'updatedBy', 'size'] as const;
export type SystemNameAttribute = (typeof SYSTEM_NAME_ATTRIBUTES)[number];
export const SYSTEM_NAME_ATTRIBUTE_LABELS: Record<SystemNameAttribute, string> = {
  version: 'Sürüm',
  updatedAt: 'Son değişiklik',
  updatedBy: 'Sürümü ekleyen',
  size: 'Boyut',
};

export const nameAttributeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('system'), key: z.enum(SYSTEM_NAME_ATTRIBUTES) }),
  z.object({ kind: z.literal('custom'), id: z.uuid() }),
]);
export type NameAttribute = z.infer<typeof nameAttributeSchema>;

export const createZipDownloadSchema = z
  .object({
    documentIds: z.array(z.uuid()).max(ZIP_LIMITS.files).default([]),
    folderIds: z.array(z.uuid()).max(200).default([]),
    /** Yalnızca doğrudan seçilen dosyaların adına eklenir (Forma) */
    nameAttributes: z.array(nameAttributeSchema).max(NAME_ATTRIBUTE_LIMIT).default([]),
    delimiter: nameDelimiterSchema.default('_'),
  })
  .refine((v) => v.documentIds.length + v.folderIds.length > 0, {
    message: 'En az bir dosya ya da klasör seçilmeli',
  });
export type CreateZipDownloadInput = z.input<typeof createZipDownloadSchema>;

export const zipDownloadTicketSchema = z.object({
  /** API'ye göre yol (`/downloads/…`); tarayıcı API adresinin önüne ekleyip açar */
  path: z.string(),
  fileName: z.string(),
  fileCount: z.number().int(),
  totalBytes: z.number().int(),
  expiresInSeconds: z.number().int(),
});
export type ZipDownloadTicket = z.infer<typeof zipDownloadTicketSchema>;

/**
 * İşletim sistemlerinin kabul etmediği karakterler (`<>:"/\|?*`, denetim karakterleri) `_` olur;
 * baştaki/sondaki boşluk ve nokta atılır (Windows). Boş ad `_`.
 */
export function safeFileName(name: string): string {
  const cleaned = name
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '');
  return cleaned || '_';
}

/** Çift yönlü yazım karakterleri: uzantı yanıltması ("a‮gpj.exe" → "aexe.jpg" görünür) */
// eslint-disable-next-line no-misleading-character-class
const BIDI = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/**
 * Dışarıdan gelen (ör. BCF eki) dosya adını güvenli ada çevirir: son yol parçası, çift yönlü
 * karakterler atılır, yasak karakterler `_` olur, `.`/`..` ve boş ad `_` (2.12 bulgu 11).
 */
export function cleanFileName(name: string, max = 200): string {
  const last = name.split(/[\\/]/).pop() ?? '';
  return safeFileName(last.replace(BIDI, '')).slice(0, max) || '_';
}

/** "A-101.pdf" + ["Mimari", "v3"] + "_" → "A-101_Mimari_v3.pdf"; boş değerler atlanır */
export function appendToFileName(name: string, values: readonly string[], delimiter: string) {
  const parts = values.map((v) => v.trim()).filter(Boolean);
  if (!parts.length) return name;
  const dot = name.lastIndexOf('.');
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  return `${base}${delimiter}${parts.join(delimiter)}${ext}`;
}

/**
 * ZIP içinde aynı yol ikinci kez gelirse " (2)", " (3)" … eklenir. Karşılaştırma büyük/küçük harf
 * duyarsızdır (Windows ve macOS'ta aynı dosya).
 */
export function uniquePath(used: Set<string>, path: string): string {
  const key = (p: string) => p.toLocaleLowerCase('tr');
  if (!used.has(key(path))) {
    used.add(key(path));
    return path;
  }
  const slash = path.lastIndexOf('/');
  const dir = path.slice(0, slash + 1);
  const file = path.slice(slash + 1);
  const dot = file.lastIndexOf('.');
  const [base, ext] = dot > 0 ? [file.slice(0, dot), file.slice(dot)] : [file, ''];
  for (let n = 2; ; n++) {
    const candidate = `${dir}${base} (${n})${ext}`;
    if (!used.has(key(candidate))) {
      used.add(key(candidate));
      return candidate;
    }
  }
}
