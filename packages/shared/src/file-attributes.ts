import { z } from 'zod';
import { documentSchema } from './files.js';

/**
 * Dosya öznitelikleri (dilim 2.10a; Forma: File Attributes). Proje düzeyinde tanımlanır, klasöre
 * eklenir (zorunlu olabilir; alt klasör kendi ayarı yoksa üst klasörden devralır), değer sürüm
 * başınadır ve yeni sürüme aktarılır.
 */

export const FILE_ATTRIBUTE_KINDS = ['text', 'date', 'list'] as const;
export const fileAttributeKindSchema = z.enum(FILE_ATTRIBUTE_KINDS);
export type FileAttributeKind = z.infer<typeof fileAttributeKindSchema>;
export const FILE_ATTRIBUTE_KIND_LABELS: Record<FileAttributeKind, string> = {
  text: 'Text',
  date: 'Date',
  list: 'Drop-down list',
};
/** Forma sınırları: metin 255 karakter, liste en çok 400 değer */
export const FILE_ATTRIBUTE_TEXT_MAX = 255;
export const FILE_ATTRIBUTE_OPTIONS_MAX = 400;
/** Bir klasöre eklenebilecek en çok öznitelik */
export const FOLDER_ATTRIBUTES_MAX = 50;

export const fileAttributeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: fileAttributeKindSchema,
  options: z.array(z.string()),
  description: z.string().nullable(),
});
export type FileAttribute = z.infer<typeof fileAttributeSchema>;

const nameSchema = z.string().trim().min(1, 'Ad boş olamaz').max(100);
const optionsSchema = z
  .array(z.string().trim().min(1, 'Değer boş olamaz').max(100))
  .max(FILE_ATTRIBUTE_OPTIONS_MAX)
  .refine((o) => new Set(o).size === o.length, 'Değerler benzersiz olmalı');
const descriptionSchema = z.string().trim().max(500).nullable();

export const createFileAttributeSchema = z
  .object({
    name: nameSchema,
    kind: fileAttributeKindSchema,
    options: optionsSchema.default([]),
    description: descriptionSchema.default(null),
  })
  .refine((a) => a.kind !== 'list' || a.options.length > 0, {
    message: 'Açılır liste en az bir değer ister',
    path: ['options'],
  });
export type CreateFileAttributeInput = z.input<typeof createFileAttributeSchema>;
/** Tür değiştirilemez (değerler anlamını yitirir) */
export const updateFileAttributeSchema = z
  .object({ name: nameSchema, options: optionsSchema, description: descriptionSchema })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Değişiklik yok');
export type UpdateFileAttributeInput = z.infer<typeof updateFileAttributeSchema>;

/** Değer türüne uygun mu; değilse Türkçe ileti */
export function validateAttributeValue(
  attr: Pick<FileAttribute, 'name' | 'kind' | 'options'>,
  value: string,
) {
  const bad = `"${attr.name}" için geçersiz değer`;
  switch (attr.kind) {
    case 'text':
      return value.length <= FILE_ATTRIBUTE_TEXT_MAX ? null : bad;
    case 'date':
      return z.iso.date().safeParse(value).success ? null : bad;
    case 'list':
      return attr.options.includes(value) ? null : bad;
  }
}

// --- Klasör ayarı ---

export const folderAttributeItemSchema = z.object({
  attributeId: z.uuid(),
  required: z.boolean(),
});
export const folderAttributesSchema = z.object({
  /** Ayar bu klasörün kendisinin mi (yoksa üst klasörden devralınan mı) */
  own: z.boolean(),
  /** Devralınıyorsa ayarın geldiği klasör; hiçbir üstte ayar yoksa null */
  inheritedFrom: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  items: z.array(folderAttributeItemSchema),
  /** Öznitelik ekleyip çıkarabilir (Düzenle) */
  canEdit: z.boolean(),
  /** Zorunluluğu değiştirebilir ve var olanı çıkarabilir (Yönet) */
  canManage: z.boolean(),
});
export type FolderAttributes = z.infer<typeof folderAttributesSchema>;
export const setFolderAttributesSchema = z.discriminatedUnion('inherit', [
  /** Kendi ayarını bırakıp üst klasörden devral */
  z.object({ inherit: z.literal(true) }),
  z.object({
    inherit: z.literal(false),
    items: z
      .array(folderAttributeItemSchema)
      .max(FOLDER_ATTRIBUTES_MAX)
      .refine(
        (i) => new Set(i.map((x) => x.attributeId)).size === i.length,
        'Öznitelik yinelenmiş',
      ),
  }),
]);
export type SetFolderAttributesInput = z.infer<typeof setFolderAttributesSchema>;

// --- Değerler ---

/** Öznitelik kimliği → değer (metin, YYYY-AA-GG ya da liste değeri); null siler */
export const attributeValuesInputSchema = z.record(
  z.uuid(),
  z.string().max(FILE_ATTRIBUTE_TEXT_MAX).nullable(),
);
export const setDocumentAttributesSchema = z.object({ values: attributeValuesInputSchema });
export const bulkAttributeValuesSchema = z.object({
  rows: z
    .array(z.object({ documentId: z.uuid(), values: attributeValuesInputSchema }))
    .min(1)
    .max(500),
});
export type BulkAttributeValuesInput = z.infer<typeof bulkAttributeValuesSchema>;

/** Klasördeki etkin öznitelik (liste sütunları ve ayrıntılar için) */
export const effectiveAttributeSchema = fileAttributeSchema.extend({ required: z.boolean() });
export type EffectiveAttribute = z.infer<typeof effectiveAttributeSchema>;

/** Zorunlu ama boş öznitelikler */
export const missingAttributes = (attrs: EffectiveAttribute[], values: Record<string, string>) =>
  attrs.filter((a) => a.required && !values[a.id]?.trim()).map((a) => a.name);

// --- Ayrıntılar paneli (Forma: View File Details) ---

export const documentDetailsSchema = z.object({
  document: documentSchema,
  path: z.array(z.object({ id: z.uuid(), name: z.string() })),
  /** Görebildiği işaretlemeler (güncel sürüm): yayımlanmış ve kendi taslakları */
  markups: z.object({ published: z.number().int(), unpublished: z.number().int() }),
  /** Dosyaya yerleşik, görebildiği Issue'lar: durum → sayı */
  issues: z.record(z.string(), z.number().int()),
  /** Klasörün etkin öznitelikleri ve güncel sürümdeki değerler */
  attributes: z.array(effectiveAttributeSchema.extend({ value: z.string().nullable() })),
  canEditAttributes: z.boolean(),
});
export type DocumentDetails = z.infer<typeof documentDetailsSchema>;
