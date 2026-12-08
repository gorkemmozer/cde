// Ayrıntılı rapordaki fotoğraflar (Issue 2.6c, RFI 3.1e): kayıt eklerinden PNG/JPEG, bellek ve
// süre için sınırlı (2.12 bulgu 4)
import type { PrismaClient } from '@cde/db';
import type { FileStorage } from '../infra/storage.js';

const PHOTOS_PER_RECORD = 6;
const PHOTOS_TOTAL = 300;
const PHOTO_MAX_BYTES = 8 * 1024 * 1024;
const PHOTOS_TOTAL_BYTES = 150 * 1024 * 1024;
const PHOTO_TYPES = ['image/png', 'image/jpeg'];

export async function loadReportPhotos(
  db: PrismaClient,
  storage: FileStorage,
  recordIds: readonly string[],
): Promise<Map<string, Buffer[]>> {
  const photos = new Map<string, Buffer[]>();
  const rows = await db.recordAttachment.findMany({
    where: { recordId: { in: [...recordIds] }, deletedAt: null, contentType: { in: PHOTO_TYPES } },
    orderBy: { createdAt: 'asc' },
    select: { recordId: true, storageKey: true },
  });
  let total = 0;
  let totalBytes = 0;
  for (const a of rows) {
    const list = photos.get(a.recordId) ?? [];
    if (list.length >= PHOTOS_PER_RECORD || total >= PHOTOS_TOTAL) continue;
    if (totalBytes >= PHOTOS_TOTAL_BYTES) break;
    const bytes = await storage.read(a.storageKey, PHOTO_MAX_BYTES);
    if (!bytes) continue;
    photos.set(a.recordId, [...list, bytes]);
    total++;
    totalBytes += bytes.length;
  }
  return photos;
}
