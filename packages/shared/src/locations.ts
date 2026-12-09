// Konumlar (dilim 2.11c, ADR 0028; Forma/ACC "Locations"): proje başına ağaç (Bina > Kat > Alan).
// Issue'lar bir konuma bağlanır; süzgeç alt konumları da kapsar.
import { z } from 'zod';

export const LOCATION_LIMITS = { nodes: 5000, depth: 10, name: 100 } as const;
/** İçe/dışa aktarmada yol ayracı */
export const LOCATION_PATH_SEPARATOR = ' > ';

const name = z
  .string()
  .trim()
  .min(1, 'Location name cannot be empty')
  .max(LOCATION_LIMITS.name)
  .refine((s) => !s.includes('>'), 'A location name cannot contain ">"');

export const locationSchema = z.object({
  id: z.uuid(),
  parentId: z.uuid().nullable(),
  name: z.string(),
  position: z.number().int(),
});
export type Location = z.infer<typeof locationSchema>;

export const locationListSchema = z.object({
  /** Ağaç sırasıyla (önce üst, kardeşler `position` sırasıyla) */
  items: z.array(locationSchema),
  canManage: z.boolean(),
});
export type LocationList = z.infer<typeof locationListSchema>;

export const createLocationSchema = z.object({ parentId: z.uuid().nullable(), name });
export const updateLocationSchema = z
  .object({
    name,
    /** Taşıma: yeni üst (null = kök); kendi alt ağacına taşınamaz */
    parentId: z.uuid().nullable(),
    /** Kardeşler arasında yeni sıra (0'dan) */
    position: z.number().int().min(0).max(LOCATION_LIMITS.nodes),
  })
  .partial()
  .refine((b) => Object.values(b).some((v) => v !== undefined), 'No changes');
export type UpdateLocationInput = z.infer<typeof updateLocationSchema>;

export const importLocationsSchema = z.object({
  /** Girintili satırlar (sekme ya da 2 boşluk) ya da "Bina > Kat > Alan" yolları */
  text: z.string().max(500_000),
});

/** Ağaç sırası: önce kökler `position` sırasıyla, her düğümün altında çocukları */
export function sortLocations<T extends Location>(items: readonly T[]): T[] {
  const children = new Map<string | null, T[]>();
  for (const l of items) children.set(l.parentId, [...(children.get(l.parentId) ?? []), l]);
  for (const list of children.values())
    list.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'tr'));
  const out: T[] = [];
  const walk = (parent: string | null) => {
    for (const l of children.get(parent) ?? []) {
      out.push(l);
      walk(l.id);
    }
  };
  walk(null);
  return out;
}

/** Konumun kökten kendisine adları */
export function locationPath(id: string, items: readonly Location[]): string[] {
  const byId = new Map(items.map((l) => [l.id, l]));
  const path: string[] = [];
  const seen = new Set<string>();
  for (
    let cur = byId.get(id);
    cur && !seen.has(cur.id);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined
  ) {
    seen.add(cur.id);
    path.unshift(cur.name);
  }
  return path;
}

/** Konum ve tüm alt konumlarının kimlikleri */
export function locationSubtree(id: string, items: readonly Location[]): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const l of items)
      if (l.parentId && out.has(l.parentId) && !out.has(l.id)) {
        out.add(l.id);
        grew = true;
      }
  }
  return out;
}

/** Derinlik (kök = 1) */
export const locationDepth = (id: string, items: readonly Location[]) =>
  locationPath(id, items).length;

/**
 * İçe aktarma metnini yollara çevirir. Satır `>` içeriyorsa yol; değilse girinti (sekme = 1, iki boşluk
 * = 1 düzey) üst satıra göre düzeyi verir. Boş satırlar atlanır. Hatalı girinti (bir düzeyden fazla
 * atlama) satır numarasıyla bildirilir.
 */
export function parseLocationOutline(text: string): { paths: string[][]; errors: string[] } {
  const paths: string[][] = [];
  const errors: string[] = [];
  const stack: string[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) return;
    if (raw.includes('>')) {
      const parts = raw.split('>').map((p) => p.trim());
      if (parts.some((p) => !p)) return errors.push(`Line ${i + 1}: empty name`);
      paths.push(parts);
      stack.length = 0;
      stack.push(...parts);
      return;
    }
    const indent = /^[\t ]*/.exec(raw)?.[0] ?? '';
    const level = [...indent].reduce((n, c) => n + (c === '\t' ? 2 : 1), 0) >> 1;
    if (level > stack.length) return errors.push(`Line ${i + 1}: indented more than one level`);
    stack.length = level;
    stack.push(raw.trim());
    paths.push([...stack]);
  });
  for (const p of paths)
    if (p.length > LOCATION_LIMITS.depth)
      errors.push(`"${p.join(LOCATION_PATH_SEPARATOR)}": at most ${LOCATION_LIMITS.depth} levels`);
    else if (p.some((n) => n.length > LOCATION_LIMITS.name))
      errors.push(
        `"${p.join(LOCATION_PATH_SEPARATOR)}": names are at most ${LOCATION_LIMITS.name} characters`,
      );
  return { paths, errors };
}

export const locationImportResultSchema = z.object({
  created: z.number().int(),
  existing: z.number().int(),
});
export type LocationImportResult = z.infer<typeof locationImportResultSchema>;
