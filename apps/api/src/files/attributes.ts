// Dosya öznitelikleri (dilim 2.10a): klasörün etkin ayarı (devralma), değer yazma, yeni sürüme
// aktarma. Kurallar `packages/shared/src/file-attributes.ts`.
import {
  fileAttributeKindSchema,
  validateAttributeValue,
  type EffectiveAttribute,
  type FileAttribute,
} from '@cde/shared';
import type { Prisma, PrismaClient } from '@cde/db';
import { HttpError } from '../http/errors.js';

type Db = PrismaClient | Prisma.TransactionClient;

export const toFileAttribute = (a: {
  id: string;
  name: string;
  kind: string;
  options: string[];
  description: string | null;
}): FileAttribute => ({
  id: a.id,
  name: a.name,
  kind: fileAttributeKindSchema.parse(a.kind),
  options: a.options,
  description: a.description,
});

/**
 * Ayarı belirleyen klasör: kendisi ya da kendi ayarı olan en yakın üst klasör (Forma: alt klasörler
 * üst klasörün ayarını devralır). Hiçbiri yoksa null (öznitelik yok).
 */
export async function attributeSource(db: Db, folderId: string) {
  let id: string | null = folderId;
  for (let depth = 0; id && depth < 100; depth++) {
    const f: { id: string; name: string; parentId: string | null; ownAttributes: boolean } | null =
      await db.folder.findUnique({
        where: { id },
        select: { id: true, name: true, parentId: true, ownAttributes: true },
      });
    if (!f) return null;
    if (f.ownAttributes) return { id: f.id, name: f.name };
    id = f.parentId;
  }
  return null;
}

/** Klasörün etkin öznitelikleri (sırasıyla) */
export async function effectiveAttributes(db: Db, folderId: string): Promise<EffectiveAttribute[]> {
  const source = await attributeSource(db, folderId);
  if (!source) return [];
  const rows = await db.folderAttribute.findMany({
    where: { folderId: source.id },
    include: { attribute: true },
    orderBy: { position: 'asc' },
  });
  return rows.map((r) => ({ ...toFileAttribute(r.attribute), required: r.required }));
}

/** Sürümün değerleri: öznitelik kimliği → değer */
export async function versionValues(db: Db, versionId: string) {
  const rows = await db.versionAttributeValue.findMany({ where: { versionId } });
  return Object.fromEntries(rows.map((r) => [r.attributeId, r.value]));
}

/**
 * Değerleri sürüme yazar. Her öznitelik klasörde etkin olmalı ve değer türüne uymalı; null/boş
 * değer siler. Değişen alanların adlarını döner (denetim kaydı).
 */
export async function applyAttributeValues(
  tx: Prisma.TransactionClient,
  versionId: string,
  effective: EffectiveAttribute[],
  values: Record<string, string | null>,
) {
  const current = await versionValues(tx, versionId);
  const changed: string[] = [];
  for (const [attributeId, raw] of Object.entries(values)) {
    const attr = effective.find((a) => a.id === attributeId);
    if (!attr)
      throw new HttpError(400, 'invalid_attribute', 'The attribute is not used in this folder');
    const value = raw?.trim() ? raw.trim() : null;
    if (value !== null) {
      const err = validateAttributeValue(attr, value);
      if (err) throw new HttpError(400, 'invalid_attribute', err);
    }
    if ((current[attributeId] ?? null) === value) continue;
    changed.push(attr.name);
    if (value === null)
      await tx.versionAttributeValue.deleteMany({ where: { versionId, attributeId } });
    else
      await tx.versionAttributeValue.upsert({
        where: { versionId_attributeId: { versionId, attributeId } },
        create: { versionId, attributeId, value },
        update: { value },
      });
  }
  return changed;
}

/** Değerleri bir sürümden ötekine kopyalar (yeni sürüm, kopya, güncel yap) */
export async function copyAttributeValues(
  tx: Prisma.TransactionClient,
  fromVersionId: string,
  toVersionId: string,
) {
  const rows = await tx.versionAttributeValue.findMany({ where: { versionId: fromVersionId } });
  if (!rows.length) return 0;
  await tx.versionAttributeValue.createMany({
    data: rows.map((r) => ({ versionId: toVersionId, attributeId: r.attributeId, value: r.value })),
    skipDuplicates: true,
  });
  return rows.length;
}

/** Yeni sürüm: bir önceki sürümün değerleri aktarılır (Forma; işaretlemelerdeki gibi) */
export async function promoteAttributes(
  tx: Prisma.TransactionClient,
  version: { id: string; documentId: string; number: number },
) {
  const previous = await tx.version.findFirst({
    where: { documentId: version.documentId, number: { lt: version.number } },
    orderBy: { number: 'desc' },
    select: { id: true },
  });
  return previous ? copyAttributeValues(tx, previous.id, version.id) : 0;
}
