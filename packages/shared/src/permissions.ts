import { z } from 'zod';
import { hasAtLeastRole, type ProjectRole } from './roles.js';

/**
 * Proje içi işlemler ve gereken en düşük rol. Tüm yetki kararları buradan verilir;
 * API ve web aynı fonksiyonları kullanır.
 */
export const ACTION_MIN_ROLE = {
  'project.read': 'viewer',
  'project.manage': 'admin', // ad, ayarlar
  'member.read': 'viewer',
  'member.manage': 'admin',
  'folder.read': 'viewer',
  'folder.create': 'editor',
  'folder.manage': 'admin', // yeniden adlandırma, silme, klasör yetkileri
  'document.read': 'viewer',
  'document.upload': 'editor',
  'document.delete': 'admin',
} as const satisfies Record<string, ProjectRole>;

export type ProjectAction = keyof typeof ACTION_MIN_ROLE;
export const projectActionSchema = z.enum(
  Object.keys(ACTION_MIN_ROLE) as [ProjectAction, ...ProjectAction[]],
);

/** Bir rol bu işlemi yapabilir mi? Rol yoksa (üye değil) hiçbir işlem yapılamaz. */
export function can(role: ProjectRole | null | undefined, action: ProjectAction): boolean {
  if (!role) return false;
  return hasAtLeastRole(role, ACTION_MIN_ROLE[action]);
}

/**
 * Bir klasördeki etkin rol: proje rolü ile klasörün kendisinde veya üst klasörlerinde verilmiş
 * yetkilerin en yükseği. Klasör yetkisi yalnızca yükseltir; proje üyesi olmayan kişiye klasör
 * yetkisi tek başına erişim vermez.
 *
 * @param folderGrants Klasörden köke kadar zincirde bu kullanıcıya verilmiş roller (sıra önemsiz).
 */
export function effectiveFolderRole(
  projectRole: ProjectRole | null | undefined,
  folderGrants: readonly ProjectRole[],
): ProjectRole | null {
  if (!projectRole) return null;
  return folderGrants.reduce<ProjectRole>(
    (best, grant) => (hasAtLeastRole(grant, best) ? grant : best),
    projectRole,
  );
}

/** Sistem düzeyi yetkiler Keycloak realm rollerinden gelir. */
export const SYSTEM_ROLES = { projectCreator: 'project-creator' } as const;
