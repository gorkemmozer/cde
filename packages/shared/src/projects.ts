import { projectAddressSchema, projectTypeSchema } from './project-settings.js';
import { z } from 'zod';
import { effectiveAttributeSchema } from './file-attributes.js';
import { documentSchema } from './files.js';
import { folderLevelSchema } from './permissions.js';

const name = z.string().trim().min(1, 'Name cannot be empty').max(200);

/** Proje kodu: kısa, benzersiz, dosya adlarında kullanılabilir (ör. BLG-01). */
export const projectCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{1,19}$/, 'Code: 2–20 characters, letters, digits and hyphens');

export const createProjectSchema = z.object({
  name,
  code: projectCodeSchema,
  description: z.string().trim().max(2000).optional(),
});
export type CreateProjectInput = z.infer<typeof createProjectSchema>;

export const projectSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  code: z.string(),
  description: z.string().nullable(),
  rootFolderId: z.uuid(),
  /** Proje yöneticisi mi (ADR 0010) */
  isAdmin: z.boolean(),
  createdAt: z.iso.datetime(),
  // Proje ayarları (2.11b)
  type: projectTypeSchema.nullable(),
  address: projectAddressSchema,
  timeZone: z.string(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  /** Görsel varsa son değişiklik zamanı (önbellek anahtarı); yoksa null */
  imageUpdatedAt: z.iso.datetime().nullable(),
  emailNotifications: z.boolean(),
});
export type Project = z.infer<typeof projectSchema>;

export const memberSchema = z.object({
  userId: z.uuid(),
  username: z.string(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  isAdmin: z.boolean(),
  company: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  roles: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export type Member = z.infer<typeof memberSchema>;

const roleIds = z.array(z.uuid()).max(50);

export const addMemberSchema = z.object({
  email: z.email(),
  isAdmin: z.boolean().default(false),
  companyId: z.uuid().nullable().default(null),
  roleIds: roleIds.default([]),
  /** Kolaylık: eklenirken kök klasörde kişiye verilecek seviye (yoksa hiçbir klasörü görmez) */
  rootLevel: folderLevelSchema.exclude(['none']).optional(),
});
export type AddMemberInput = z.input<typeof addMemberSchema>;

export const updateMemberSchema = z
  .object({ isAdmin: z.boolean(), companyId: z.uuid().nullable(), roleIds })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'No changes');
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;

/** Kurum düzeyi şirket kaydı (ADR 0010) */
export const companySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  trade: z.string().nullable(),
  address: z.string().nullable(),
});
export type Company = z.infer<typeof companySchema>;
export const createCompanySchema = z.object({
  name,
  trade: z.string().trim().max(200).optional(),
  address: z.string().trim().max(1000).optional(),
});

/** Kurum düzeyi rol (iş unvanı) */
export const roleSchema = z.object({ id: z.uuid(), name: z.string() });
export type Role = z.infer<typeof roleSchema>;
export const createRoleSchema = z.object({ name: name.max(100) });

/** Klasör adı: dosya sistemi ve URL'lerde sorun çıkaracak karakterler yok. */
export const folderNameSchema = name
  // Kontrol karakterleri (NUL PostgreSQL'de hata verir, satır sonu…) dosya adındaki gibi reddedilir
  // eslint-disable-next-line no-control-regex
  .regex(/^[^/\\:*?"<>|\u0000-\u001f]+$/, 'A folder name cannot contain / \\ : * ? " < > |')
  .refine((n) => n !== '.' && n !== '..', 'Invalid folder name');

export const createFolderSchema = z.object({ parentId: z.uuid(), name: folderNameSchema });
export const renameFolderSchema = z.object({ name: folderNameSchema });

export const folderSchema = z.object({
  id: z.uuid(),
  parentId: z.uuid().nullable(),
  name: z.string(),
  /** Bu klasördeki etkin yetki seviyem */
  myLevel: folderLevelSchema,
  createdAt: z.iso.datetime(),
});
export type Folder = z.infer<typeof folderSchema>;

export const folderContentsSchema = z.object({
  folder: folderSchema,
  /** Kökten bu klasöre kadar (kök dahil) – breadcrumb için */
  path: z.array(z.object({ id: z.uuid(), name: z.string() })),
  folders: z.array(folderSchema),
  documents: z.array(documentSchema),
  /** Klasörün etkin öznitelikleri (2.10a): liste sütunları */
  attributes: z.array(effectiveAttributeSchema),
});
export type FolderContents = z.infer<typeof folderContentsSchema>;

export const apiErrorSchema = z.object({ error: z.string(), message: z.string() });

/** Klasör yükleme (dilim 1.7d): hedefin altında oluşturulacak/yeniden kullanılacak klasör yolları */
/** Klasör yüklemede tek istekte oluşturulabilecek en fazla klasör (tüm ara klasörler dahil) */
export const MAX_TREE_FOLDERS = 2000;

/** Yolların tüm ön ekleri (benzersiz): oluşturulacak/yeniden kullanılacak klasörler */
export function treePrefixes(paths: readonly (readonly string[])[]): string[][] {
  const all = new Map<string, string[]>();
  for (const path of paths)
    for (let i = 1; i <= path.length; i++) {
      const prefix = path.slice(0, i);
      all.set(JSON.stringify(prefix), prefix);
    }
  return [...all.values()].sort((a, b) => a.length - b.length);
}

export const folderTreeSchema = z.object({
  paths: z
    .array(z.array(folderNameSchema).min(1).max(30))
    .min(1)
    .max(MAX_TREE_FOLDERS, 'At most 2,000 folders at a time')
    // Yol sayısı değil klasör sayısı sınırlanır: 2000 yol × 30 derinlik 60.000 klasör olurdu
    .refine(
      (paths) => treePrefixes(paths).length <= MAX_TREE_FOLDERS,
      'At most 2,000 folders at a time',
    ),
});
export type FolderTreeInput = z.infer<typeof folderTreeSchema>;
export const folderTreeResultSchema = z.object({
  folders: z.array(z.object({ path: z.array(z.string()), id: z.uuid(), created: z.boolean() })),
});
export type FolderTreeResult = z.infer<typeof folderTreeResultSchema>;
