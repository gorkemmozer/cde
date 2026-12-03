// Issue → BCF konusu (dilim 2.7). Modelde yerleşimi olan Issue bakış noktası (kamera + seçili
// eleman) alır; kamera IFC dünya koordinatına türevin `meta.coordinates`'ı ile çevrilir.
import { BCF_PRIORITY_NAMES, BCF_STATUS_NAMES, cameraToBcf, type Issue } from '@cde/shared';
import type { PrismaClient } from '@cde/db';
import { randomUUID } from 'node:crypto';
import type { FileStorage } from '../infra/storage.js';
import type { BcfDocument, BcfTopic, BcfViewpoint } from './bcf.js';

/** Ek sınırları (bellek): dosya başına ve toplam */
const ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024;
const ATTACHMENTS_TOTAL_BYTES = 200 * 1024 * 1024;
const SNAPSHOT_TYPES = new Set(['image/png', 'image/jpeg']);

export async function bcfTopics(
  db: PrismaClient,
  storage: FileStorage,
  issues: Issue[],
): Promise<BcfTopic[]> {
  const ids = issues.map((i) => i.id);
  const [rows, comments, attachments] = await Promise.all([
    db.issue.findMany({
      where: { recordId: { in: ids } },
      select: { recordId: true, bcfGuid: true },
    }),
    db.recordComment.findMany({
      where: { recordId: { in: ids }, deletedAt: null },
      include: { author: { select: { name: true, username: true, email: true } } },
      orderBy: { createdAt: 'asc' },
    }),
    db.recordAttachment.findMany({
      where: { recordId: { in: ids }, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { recordId: true, name: true, storageKey: true, contentType: true, sizeBytes: true },
    }),
  ]);
  const bcfGuid = new Map(rows.map((r) => [r.recordId, r.bcfGuid]));
  const userIds = [
    ...new Set([
      ...issues.map((i) => i.createdBy.id),
      ...issues.flatMap((i) =>
        i.assignee?.principalType === 'member' ? [i.assignee.principalId] : [],
      ),
    ]),
  ];
  const users = await db.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, email: true, name: true, username: true },
  });
  // BCF'de kişi e-postayla tanınır (Revit, Forma); yoksa ad
  const who = (id: string, fallback: string) => users.find((u) => u.id === id)?.email ?? fallback;
  const coords = new Map<string, number[] | null>();
  for (const v of new Set(
    issues.flatMap((i) => (i.placement?.kind === 'model' ? [i.placement.versionId] : [])),
  ))
    coords.set(v, await modelCoordinates(db, v));

  let total = 0;
  const read = async (a: (typeof attachments)[number]): Promise<BcfDocument | null> => {
    if (
      Number(a.sizeBytes) > ATTACHMENT_MAX_BYTES ||
      total + Number(a.sizeBytes) > ATTACHMENTS_TOTAL_BYTES
    )
      return null;
    const bytes = await storage.read(a.storageKey, ATTACHMENT_MAX_BYTES);
    if (!bytes) return null;
    total += bytes.length;
    return { name: a.name, bytes };
  };

  const topics: BcfTopic[] = [];
  for (const i of issues) {
    const files = attachments.filter((a) => a.recordId === i.id);
    // İlk görsel bakış noktasının anlık görüntüsü olur, diğer ekler belge
    const snapshotFile = files.find((a) => SNAPSHOT_TYPES.has(a.contentType));
    const viewpoints: BcfViewpoint[] = [];
    const p = i.placement;
    if (p?.kind === 'model') {
      const c = coords.get(p.versionId);
      const cam = c ? cameraToBcf(p.camera, c) : null;
      viewpoints.push({
        guid: randomUUID(),
        camera: cam && {
          position: cam.position,
          direction: cam.direction,
          up: cam.up,
          fieldOfView: 60,
        },
        selection: p.guid ? [p.guid] : [],
        snapshot: snapshotFile ? await read(snapshotFile) : null,
      });
    }
    const docs: BcfDocument[] = [];
    for (const a of files) {
      if (a === snapshotFile && viewpoints.length) continue;
      const d = await read(a);
      if (d) docs.push(d);
    }
    const a = i.assignee;
    topics.push({
      guid: bcfGuid.get(i.id) ?? i.id,
      type: i.type.name,
      status: BCF_STATUS_NAMES[i.status],
      title: i.title,
      priority: i.priority ? BCF_PRIORITY_NAMES[i.priority] : null,
      index: i.number,
      labels: [i.type.category],
      creationDate: new Date(i.createdAt),
      creationAuthor: who(i.createdBy.id, i.createdBy.name),
      modifiedDate: new Date(i.updatedAt),
      dueDate: i.dueDate,
      assignedTo: a ? (a.principalType === 'member' ? who(a.principalId, a.name) : a.name) : null,
      description: i.description,
      comments: comments
        .filter((c) => c.recordId === i.id)
        .map((c) => ({
          guid: c.bcfGuid ?? c.id,
          date: c.createdAt,
          author: c.author.email ?? c.author.name ?? c.author.username,
          text: c.body,
        })),
      viewpoints,
      documents: docs,
    });
  }
  return topics;
}

/** Sürümün Fragments türevindeki model koordinatları (yoksa null: kamera yazılmaz) */
export async function modelCoordinates(db: PrismaClient, versionId: string) {
  const d = await db.derivative.findUnique({
    where: { versionId_kind: { versionId, kind: 'fragments' } },
    select: { meta: true },
  });
  const c = (d?.meta as { coordinates?: unknown } | null)?.coordinates;
  return Array.isArray(c) && c.length >= 3 && c.every((v) => typeof v === 'number')
    ? (c as number[])
    : null;
}
