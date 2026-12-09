import { z } from 'zod';
import { ALL_MEMBERS, folderLevelSchema, principalTypeSchema } from './permissions.js';

/** Klasöre verilebilen seviyeler ("Erişim yok" verilmez, girdi silinir) */
export const grantableLevelSchema = folderLevelSchema.exclude(['none']);

/** Hedef kimliği: "tüm üyeler" için 'all', diğerleri için UUID */
export const isValidPrincipal = (p: { principalType: string; principalId: string }) =>
  p.principalType === 'all'
    ? p.principalId === ALL_MEMBERS
    : z.uuid().safeParse(p.principalId).success;

export const setFolderPermissionSchema = z
  .object({
    principalType: principalTypeSchema,
    principalId: z.string().min(1).max(64),
    level: grantableLevelSchema,
  })
  .refine(isValidPrincipal, { message: 'Invalid permission target', path: ['principalId'] });
export type SetFolderPermissionInput = z.infer<typeof setFolderPermissionSchema>;

/**
 * Klasörün yetki panelindeki bir satır: hedef başına bu klasördeki etkin seviye, bu klasörde
 * verilmiş (kendi) seviye ve üst klasörlerden devralınan en yüksek seviye.
 */
export const folderPermissionRowSchema = z.object({
  principalType: principalTypeSchema,
  principalId: z.string(),
  name: z.string(),
  level: grantableLevelSchema,
  ownLevel: grantableLevelSchema.nullable(),
  inheritedLevel: grantableLevelSchema.nullable(),
  /** Devralınan seviyenin geldiği klasör */
  inheritedFrom: z.object({ id: z.uuid(), name: z.string() }).nullable(),
});
export type FolderPermissionRow = z.infer<typeof folderPermissionRowSchema>;

export const folderPermissionsSchema = z.object({
  folder: z.object({ id: z.uuid(), name: z.string() }),
  rows: z.array(folderPermissionRowSchema),
});
export type FolderPermissions = z.infer<typeof folderPermissionsSchema>;

/** Yetki raporu: her klasörde her üyenin etkin seviyesi (proje yöneticisi için) */
export const permissionReportSchema = z.object({
  /** Ağaç sırasıyla (derinlik öncelikli, Türkçe ad sırası) */
  folders: z.array(z.object({ id: z.uuid(), name: z.string(), depth: z.number().int() })),
  members: z.array(
    z.object({
      userId: z.uuid(),
      name: z.string(),
      isAdmin: z.boolean(),
      company: z.string().nullable(),
    }),
  ),
  /** levels[folderIndex][memberIndex] */
  levels: z.array(z.array(folderLevelSchema)),
});
export type PermissionReport = z.infer<typeof permissionReportSchema>;

export const PRINCIPAL_TYPE_LABELS = {
  member: 'Person',
  role: 'Role',
  company: 'Company',
  all: 'All members',
} as const;
