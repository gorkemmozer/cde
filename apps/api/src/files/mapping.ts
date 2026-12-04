import type { DocumentItem, Version } from '@cde/shared';
import type { Prisma } from '@cde/db';

const userName = { select: { id: true, name: true, username: true } } as const;
const nameOf = (u: { id: string; name: string | null; username: string }) => ({
  id: u.id,
  name: u.name ?? u.username,
});

export const versionInclude = {
  uploadedBy: userName,
  derivatives: { select: { kind: true, status: true }, orderBy: { kind: 'asc' } },
  restoredFrom: { select: { number: true } },
} as const satisfies Prisma.VersionInclude;

type VersionRow = Prisma.VersionGetPayload<{ include: typeof versionInclude }>;

export function toVersion(v: VersionRow): Version {
  return {
    id: v.id,
    number: v.number,
    sizeBytes: Number(v.sizeBytes),
    contentType: v.contentType,
    uploadedBy: nameOf(v.uploadedBy),
    createdAt: v.createdAt.toISOString(),
    derivatives: v.derivatives,
    restoredFromNumber: v.restoredFrom?.number ?? null,
  };
}

/** Doküman + son sürüm (+ sürüm sayısı, kilit, silen) */
export const documentInclude = {
  versions: {
    orderBy: { number: 'desc' },
    take: 1,
    include: { ...versionInclude, attributeValues: { select: { attributeId: true, value: true } } },
  },
  _count: { select: { versions: true } },
  lockedBy: userName,
  deletedBy: userName,
} as const satisfies Prisma.DocumentInclude;

type DocumentRow = Prisma.DocumentGetPayload<{ include: typeof documentInclude }>;

export function toDocument(d: DocumentRow): DocumentItem | null {
  const latest = d.versions[0];
  if (!latest) return null; // sürümü olmayan doküman listelenmez
  return {
    id: d.id,
    folderId: d.folderId,
    name: d.name,
    createdById: d.createdById,
    lock:
      d.lockedBy && d.lockedAt ? { by: nameOf(d.lockedBy), at: d.lockedAt.toISOString() } : null,
    versionCount: d._count.versions,
    latestVersion: toVersion(latest),
    attributes: Object.fromEntries(latest.attributeValues.map((v) => [v.attributeId, v.value])),
  };
}

export const deletedInfo = (d: {
  deletedAt: Date | null;
  deletedBy: { id: string; name: string | null; username: string } | null;
}) => ({
  deletedAt: (d.deletedAt ?? new Date(0)).toISOString(),
  deletedBy: d.deletedBy ? nameOf(d.deletedBy) : null,
});
