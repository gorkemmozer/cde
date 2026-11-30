import type { DocumentItem, Version } from '@cde/shared';
import type { Prisma } from '../generated/prisma/client.js';

export const versionInclude = {
  uploadedBy: { select: { id: true, name: true, username: true } },
  derivatives: { select: { kind: true, status: true }, orderBy: { kind: 'asc' } },
} as const satisfies Prisma.VersionInclude;

type VersionRow = Prisma.VersionGetPayload<{ include: typeof versionInclude }>;

export function toVersion(v: VersionRow): Version {
  return {
    id: v.id,
    number: v.number,
    sizeBytes: Number(v.sizeBytes),
    contentType: v.contentType,
    uploadedBy: { id: v.uploadedBy.id, name: v.uploadedBy.name ?? v.uploadedBy.username },
    createdAt: v.createdAt.toISOString(),
    derivatives: v.derivatives,
  };
}

/** Doküman + son sürüm (+ sürüm sayısı) */
export const documentInclude = {
  versions: { orderBy: { number: 'desc' }, take: 1, include: versionInclude },
  _count: { select: { versions: true } },
} as const satisfies Prisma.DocumentInclude;

type DocumentRow = Prisma.DocumentGetPayload<{ include: typeof documentInclude }>;

export function toDocument(d: DocumentRow): DocumentItem | null {
  const latest = d.versions[0];
  if (!latest) return null; // sürümü olmayan doküman listelenmez
  return {
    id: d.id,
    folderId: d.folderId,
    name: d.name,
    versionCount: d._count.versions,
    latestVersion: toVersion(latest),
  };
}
