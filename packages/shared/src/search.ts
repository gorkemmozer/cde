import { z } from 'zod';
import { documentSchema } from './files.js';
import { folderSchema } from './projects.js';

/**
 * Arama anahtarı: Türkçe küçük harf, aksansız, ı → i. "ÇELİK", "Çelik", "celik" aynı anahtara iner;
 * PostgreSQL'in lower()'ı İ/ı'yı doğru işlemediği için anahtar uygulamada üretilip saklanır.
 */
export function searchKey(text: string): string {
  return text
    .toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ı/g, 'i')
    .normalize('NFC');
}

export const FILE_TYPE_FILTERS = {
  pdf: ['pdf'],
  ifc: ['ifc'],
  dwg: ['dwg', 'dxf'],
  rvt: ['rvt'],
  skp: ['skp'],
  office: ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'],
  image: ['jpg', 'jpeg', 'png', 'gif', 'webp'],
} as const;
export type FileTypeFilter = keyof typeof FILE_TYPE_FILTERS;

export const searchQuerySchema = z.object({
  q: z.string().trim().max(200).default(''),
  type: z.enum(Object.keys(FILE_TYPE_FILTERS) as [FileTypeFilter, ...FileTypeFilter[]]).optional(),
  uploadedBy: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});
export type SearchQuery = z.input<typeof searchQuerySchema>;

const pathSchema = z.array(z.object({ id: z.uuid(), name: z.string() }));

export const searchResultSchema = z.object({
  folders: z.array(z.object({ folder: folderSchema, path: pathSchema })),
  documents: z.array(z.object({ document: documentSchema, path: pathSchema })),
  /** Sonuçlar sınırda kesildiyse true */
  truncated: z.boolean(),
});
export type SearchResult = z.infer<typeof searchResultSchema>;
