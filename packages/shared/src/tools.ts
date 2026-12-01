import { z } from 'zod';
import {
  appliesTo,
  ALL_MEMBERS,
  principalTypeSchema,
  type PrincipalType,
  type Subject,
} from './permissions.js';

/**
 * Araç yetkileri – ADR 0013. Her aracın sıralı seviyeleri vardır; kişinin seviyesi kendisine,
 * rolüne, şirketine veya tüm üyelere verilen girdilerin en yükseğidir. Proje yöneticisi her araçta
 * `admin`. Varsayılan yetki yoktur (kullanıcı kararı, klasörlerdeki gibi).
 */
export const TOOLS = ['issues'] as const;
export const toolSchema = z.enum(TOOLS);
export type Tool = z.infer<typeof toolSchema>;

export const ISSUE_LEVELS = [
  'none',
  'company',
  'companyAssign',
  'full',
  'manage',
  'admin',
] as const;
export const issueLevelSchema = z.enum(ISSUE_LEVELS);
export type IssueLevel = z.infer<typeof issueLevelSchema>;

export const TOOL_LEVELS = { issues: ISSUE_LEVELS } as const satisfies Record<
  Tool,
  readonly string[]
>;
export type ToolLevel<T extends Tool = Tool> = (typeof TOOL_LEVELS)[T][number];

export const TOOL_LABELS: Record<Tool, string> = { issues: 'Sorunlar (Issues)' };
export const TOOL_LEVEL_LABELS: { [T in Tool]: Record<ToolLevel<T>, string> } = {
  issues: {
    none: 'Erişim yok',
    company: 'Görüntüle, düzenle, ata (kendi şirketi)',
    companyAssign: 'Görüntüle ve düzenle (kendi şirketi), herkese ata',
    full: 'Tüm görünürlük',
    manage: 'Sorunları yönet',
    admin: 'Yönetici',
  },
};

const rank = <T extends Tool>(tool: T, level: ToolLevel<T>) =>
  (TOOL_LEVELS[tool] as readonly string[]).indexOf(level);
export const toolAtLeast = <T extends Tool>(
  tool: T,
  actual: ToolLevel<T>,
  required: ToolLevel<T>,
) => rank(tool, actual) >= rank(tool, required);

/** Girdiyle verilebilen seviyeler: `none` girdi silinerek, `admin` proje yöneticiliğiyle olur */
export const grantableToolLevels = <T extends Tool>(tool: T): ToolLevel<T>[] =>
  (TOOL_LEVELS[tool] as readonly ToolLevel<T>[]).filter((l) => l !== 'none' && l !== 'admin');

export interface ToolPermissionEntry {
  principalType: PrincipalType;
  principalId: string;
  level: string;
}

/** Kişinin araçtaki etkin seviyesi */
export function toolLevel<T extends Tool>(
  tool: T,
  entries: readonly ToolPermissionEntry[],
  subject: Subject,
): ToolLevel<T> {
  const levels = TOOL_LEVELS[tool] as readonly ToolLevel<T>[];
  if (subject.isAdmin) return levels[levels.length - 1] as ToolLevel<T>;
  let best = 0;
  for (const e of entries) {
    const r = levels.indexOf(e.level as ToolLevel<T>);
    // Girdi ile `admin` verilemez; bozuk/eski değer yok sayılır
    if (r < 0 || e.level === 'admin' || !appliesTo(e, subject)) continue;
    best = Math.max(best, r);
  }
  return levels[best] as ToolLevel<T>;
}

// --- API şemaları ---

export const setToolPermissionSchema = z
  .object({
    principalType: principalTypeSchema,
    principalId: z.string().min(1).max(64),
    level: z.string().min(1).max(32),
  })
  .refine(
    (p) =>
      p.principalType === 'all'
        ? p.principalId === ALL_MEMBERS
        : z.uuid().safeParse(p.principalId).success,
    { message: 'Geçersiz yetki hedefi', path: ['principalId'] },
  );
export type SetToolPermissionInput = z.infer<typeof setToolPermissionSchema>;

export const toolPermissionRowSchema = z.object({
  principalType: principalTypeSchema,
  principalId: z.string(),
  name: z.string(),
  level: z.string(),
});
export const toolPermissionsSchema = z.object({
  tool: toolSchema,
  rows: z.array(toolPermissionRowSchema),
});
export type ToolPermissions = z.infer<typeof toolPermissionsSchema>;

/** Kişinin projedeki araç seviyeleri (arayüz için) */
export const myToolLevelsSchema = z.object({ issues: issueLevelSchema });
export type MyToolLevels = z.infer<typeof myToolLevelsSchema>;
