import { z } from 'zod';

/** Proje içi roller; yetki kontrolü her zaman proje üyeliği üzerinden yapılır. */
export const projectRoleSchema = z.enum(['admin', 'editor', 'viewer']);
export type ProjectRole = z.infer<typeof projectRoleSchema>;

const rank: Record<ProjectRole, number> = { viewer: 0, editor: 1, admin: 2 };

/** `actual` rolü en az `required` kadar yetkili mi? */
export function hasAtLeastRole(actual: ProjectRole, required: ProjectRole): boolean {
  return rank[actual] >= rank[required];
}
