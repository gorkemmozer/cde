import { z } from 'zod';
import { documentSchema } from './files.js';
import { projectRoleSchema } from './roles.js';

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
  myRole: projectRoleSchema,
  createdAt: z.iso.datetime(),
});
export type Project = z.infer<typeof projectSchema>;

export const memberSchema = z.object({
  userId: z.uuid(),
  username: z.string(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  role: projectRoleSchema,
});
export type Member = z.infer<typeof memberSchema>;

export const addMemberSchema = z.object({
  email: z.email(),
  role: projectRoleSchema,
});
export const updateMemberSchema = z.object({ role: projectRoleSchema });

/** Klasör adı: dosya sistemi ve URL'lerde sorun çıkaracak karakterler yok. */
export const folderNameSchema = name.regex(
  /^[^/\\:*?"<>|]+$/,
  'Klasör adında / \\ : * ? " < > | olamaz',
);

export const createFolderSchema = z.object({ parentId: z.uuid(), name: folderNameSchema });

export const folderSchema = z.object({
  id: z.uuid(),
  parentId: z.uuid().nullable(),
  name: z.string(),
  myRole: projectRoleSchema,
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
