import { z } from 'zod';
import { documentSchema } from './files.js';
import { folderLevelSchema } from './permissions.js';

const name = z.string().trim().min(1, 'Ad boş olamaz').max(200);

/** Proje kodu: kısa, benzersiz, dosya adlarında kullanılabilir (ör. BLG-01). */
export const projectCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{1,19}$/, 'Kod 2–20 karakter: harf, rakam ve tire');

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
  .refine((v) => Object.keys(v).length > 0, 'Değişiklik yok');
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
export const folderNameSchema = name.regex(
  /^[^/\\:*?"<>|]+$/,
  'Klasör adında / \\ : * ? " < > | olamaz',
);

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
});
export type FolderContents = z.infer<typeof folderContentsSchema>;

export const apiErrorSchema = z.object({ error: z.string(), message: z.string() });

/** Klasör yükleme (dilim 1.7d): hedefin altında oluşturulacak/yeniden kullanılacak klasör yolları */
export const folderTreeSchema = z.object({
  paths: z
    .array(z.array(folderNameSchema).min(1).max(30))
    .min(1)
    .max(2000, 'Tek seferde en fazla 2000 klasör'),
});
export type FolderTreeInput = z.infer<typeof folderTreeSchema>;
export const folderTreeResultSchema = z.object({
  folders: z.array(z.object({ path: z.array(z.string()), id: z.uuid(), created: z.boolean() })),
});
export type FolderTreeResult = z.infer<typeof folderTreeResultSchema>;
