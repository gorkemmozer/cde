import { z } from 'zod';

/**
 * Yetki modeli – ADR 0010. Tüm yetki kararları buradan verilir; API ve web aynı fonksiyonları kullanır.
 */

/** Klasör yetki seviyeleri (sıralı). Forma'daki "Oluştur + Yayınla" (Sheets) alınmadı. */
export const FOLDER_LEVELS = ['none', 'view', 'download', 'upload', 'edit', 'manage'] as const;
export const folderLevelSchema = z.enum(FOLDER_LEVELS);
export type FolderLevel = z.infer<typeof folderLevelSchema>;

const rank = (l: FolderLevel) => FOLDER_LEVELS.indexOf(l);
export const atLeast = (actual: FolderLevel, required: FolderLevel) =>
  rank(actual) >= rank(required);
export const maxLevel = (a: FolderLevel, b: FolderLevel): FolderLevel =>
  rank(a) >= rank(b) ? a : b;

/** Klasör işlemleri ve gereken en düşük seviye */
export const FOLDER_ACTION_MIN_LEVEL = {
  'folder.read': 'view',
  'document.read': 'view',
  'document.download': 'download',
  'document.upload': 'upload',
  'folder.create': 'upload',
  'document.edit': 'edit', // başkasının dosyası: yeniden adlandır, taşı, sil, kilitle
  'folder.manage': 'manage', // klasör yetkileri, alt klasörü yeniden adlandır/sil
} as const satisfies Record<string, FolderLevel>;
export type FolderAction = keyof typeof FOLDER_ACTION_MIN_LEVEL;

export function canFolder(level: FolderLevel | null | undefined, action: FolderAction): boolean {
  return !!level && atLeast(level, FOLDER_ACTION_MIN_LEVEL[action]);
}

/** Proje düzeyi işlemler: yalnızca üyelik mi yöneticilik mi gerektiği */
export const PROJECT_ACTION_REQUIRES = {
  'project.read': 'member',
  'member.read': 'member',
  'project.manage': 'admin',
  'member.manage': 'admin',
} as const;
export type ProjectAction = keyof typeof PROJECT_ACTION_REQUIRES;

export function canProject(
  access: { isAdmin: boolean } | null | undefined,
  action: ProjectAction,
): boolean {
  if (!access) return false;
  return PROJECT_ACTION_REQUIRES[action] === 'member' || access.isAdmin;
}

/** Yetkinin verildiği hedef: kişi, rol, şirket veya tüm proje üyeleri */
export const PRINCIPAL_TYPES = ['member', 'role', 'company', 'all'] as const;
export const principalTypeSchema = z.enum(PRINCIPAL_TYPES);
export type PrincipalType = z.infer<typeof principalTypeSchema>;
/** "Tüm üyeler" girdisinin principalId değeri */
export const ALL_MEMBERS = 'all';

/** Yetki hesabında kişinin kimlikleri */
export interface Subject {
  isAdmin: boolean;
  userId: string;
  roleIds: readonly string[];
  companyId: string | null;
}

export interface PermissionEntry {
  folderId: string;
  principalType: PrincipalType;
  principalId: string;
  level: FolderLevel;
}

export function appliesTo(
  entry: Pick<PermissionEntry, 'principalType' | 'principalId'>,
  s: Subject,
): boolean {
  switch (entry.principalType) {
    case 'all':
      return true;
    case 'member':
      return entry.principalId === s.userId;
    case 'role':
      return s.roleIds.includes(entry.principalId);
    case 'company':
      return entry.principalId === s.companyId;
  }
}

/**
 * Projedeki her klasörün etkin seviyesi. Kalıtım: üst klasörün seviyesi alt klasöre iner; alt
 * klasördeki girdiler yalnızca yükseltir. Yönetici her yerde `manage`. Döngüye dayanıklı.
 */
export function folderLevels(
  folders: readonly { id: string; parentId: string | null }[],
  entries: readonly PermissionEntry[],
  subject: Subject,
): Map<string, FolderLevel> {
  const own = new Map<string, FolderLevel>();
  for (const e of entries) {
    if (appliesTo(e, subject))
      own.set(e.folderId, maxLevel(own.get(e.folderId) ?? 'none', e.level));
  }
  const children = new Map<string | null, string[]>();
  for (const f of folders) children.set(f.parentId, [...(children.get(f.parentId) ?? []), f.id]);

  const result = new Map<string, FolderLevel>();
  const stack: [string, FolderLevel][] = (children.get(null) ?? []).map((id) => [id, 'none']);
  while (stack.length) {
    const [id, inherited] = stack.pop() as [string, FolderLevel];
    if (result.has(id)) continue;
    const level = subject.isAdmin ? 'manage' : maxLevel(inherited, own.get(id) ?? 'none');
    result.set(id, level);
    for (const c of children.get(id) ?? []) stack.push([c, level]);
  }
  return result;
}

export const FOLDER_LEVEL_LABELS: Record<FolderLevel, string> = {
  none: 'Erişim yok',
  view: 'Yalnızca görüntüle',
  download: 'Görüntüle + İndir',
  upload: 'Oluştur + Yükle',
  edit: 'Düzenle',
  manage: 'Yönet',
};

/** Sistem düzeyi yetkiler Keycloak realm rollerinden gelir. */
export const SYSTEM_ROLES = { projectCreator: 'project-creator' } as const;
