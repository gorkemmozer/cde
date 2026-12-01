import {
  atLeast,
  folderLevels,
  maxLevel,
  sortByName,
  trCollator,
  type FolderLevel,
  type FolderPermissionRow,
  type PermissionEntry,
  type PermissionReport,
  type PrincipalType,
  type Subject,
} from '@cde/shared';

type Grantable = Exclude<FolderLevel, 'none'>;
const key = (t: PrincipalType, id: string) => `${t}:${id}`;
const TYPE_ORDER: Record<PrincipalType, number> = { all: 0, company: 1, role: 2, member: 3 };

/**
 * Klasör yetki panelinin satırları. `chain` kökten klasöre (dahil); `entries` zincirdeki
 * klasörlerin girdileri. Adı bulunamayan hedef (silinmiş rol vb.) gösterilmez.
 */
export function panelRows(
  chain: readonly { id: string; name: string }[],
  entries: readonly PermissionEntry[],
  nameOf: (t: PrincipalType, id: string) => string | undefined,
): FolderPermissionRow[] {
  const target = chain.at(-1);
  if (!target) return [];
  const depth = new Map(chain.map((f, i) => [f.id, i]));
  const rows = new Map<string, FolderPermissionRow>();
  // Üstten alta sırayla: devralınan = üst klasörlerdeki en yüksek (eşitlikte en üstteki kaynak)
  const ordered = [...entries]
    .filter((e) => depth.has(e.folderId) && e.level !== 'none')
    .sort((a, b) => (depth.get(a.folderId) ?? 0) - (depth.get(b.folderId) ?? 0));
  for (const e of ordered) {
    const name = nameOf(e.principalType, e.principalId);
    if (name === undefined) continue;
    const k = key(e.principalType, e.principalId);
    const row = rows.get(k) ?? {
      principalType: e.principalType,
      principalId: e.principalId,
      name,
      level: e.level as Grantable,
      ownLevel: null,
      inheritedLevel: null,
      inheritedFrom: null,
    };
    const level = e.level as Grantable;
    if (e.folderId === target.id) {
      row.ownLevel = level;
    } else if (!row.inheritedLevel || !atLeast(row.inheritedLevel, level)) {
      row.inheritedLevel = level;
      const from = chain[depth.get(e.folderId) ?? 0];
      row.inheritedFrom = from ? { id: from.id, name: from.name } : null;
    }
    row.level = maxLevel(row.ownLevel ?? 'none', row.inheritedLevel ?? 'none') as Grantable;
    rows.set(k, row);
  }
  return [...rows.values()].sort(
    (a, b) =>
      TYPE_ORDER[a.principalType] - TYPE_ORDER[b.principalType] ||
      trCollator.compare(a.name, b.name),
  );
}

/** Hedefin üst klasörlerden devraldığı en yüksek seviye (alt klasörde bunun altı verilemez) */
export function inheritedLevel(
  ancestors: readonly string[],
  entries: readonly PermissionEntry[],
  principalType: PrincipalType,
  principalId: string,
): FolderLevel {
  const set = new Set(ancestors);
  return entries
    .filter(
      (e) =>
        set.has(e.folderId) && e.principalType === principalType && e.principalId === principalId,
    )
    .reduce<FolderLevel>((m, e) => maxLevel(m, e.level), 'none');
}

export interface ReportMember extends Subject {
  name: string;
  company: string | null;
}

/** Yetki raporu: klasörler ağaç sırasıyla, her üyenin her klasördeki etkin seviyesi */
export function permissionMatrix(
  folders: readonly { id: string; parentId: string | null; name: string }[],
  entries: readonly PermissionEntry[],
  members: readonly ReportMember[],
): PermissionReport {
  const children = new Map<
    string | null,
    { id: string; parentId: string | null; name: string }[]
  >();
  for (const f of folders) children.set(f.parentId, [...(children.get(f.parentId) ?? []), f]);
  const ordered: { id: string; name: string; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (parentId: string | null, depth: number) => {
    for (const f of sortByName(children.get(parentId) ?? [])) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      ordered.push({ id: f.id, name: f.name, depth });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);

  const sortedMembers = sortByName(members);
  const perMember = sortedMembers.map((m) => folderLevels(folders, entries, m));
  return {
    folders: ordered,
    members: sortedMembers.map((m) => ({
      userId: m.userId,
      name: m.name,
      isAdmin: m.isAdmin,
      company: m.company,
    })),
    levels: ordered.map((f) => perMember.map((levels) => levels.get(f.id) ?? 'none')),
  };
}
