import type { PrismaClient } from '@cde/db';

/** Yarım kalan yükleme bu süreden sonra iptal edilir (parça adresleri 1 saat geçerli) */
export const STALE_UPLOAD_MS = 24 * 60 * 60_000;

/**
 * Yarım kalan yüklemeleri temizler (dilim 1.8a): S3 multipart iptal edilir (yüklenmiş parçalar
 * silinir), kayıt `aborted` olur ve işlem kaydına `upload.expire` yazılır. S3'te yükleme zaten
 * yoksa (`NoSuchUpload`) da kayıt kapanır; başka bir S3 hatasında kayıt bir sonraki taramaya kalır.
 */
export async function sweepStaleUploads(
  db: PrismaClient,
  abort: (key: string, s3UploadId: string) => Promise<void>,
  olderThanMs = STALE_UPLOAD_MS,
) {
  const stale = await db.upload.findMany({
    where: { status: 'pending', createdAt: { lt: new Date(Date.now() - olderThanMs) } },
    // Hedef klasör (dosya) veya kayıt (Issue eki, 2.3)
    include: {
      folder: { select: { projectId: true } },
      record: { select: { projectId: true } },
    },
    take: 200,
  });
  let closed = 0;
  for (const u of stale) {
    try {
      await abort(u.storageKey, u.s3UploadId);
    } catch (err) {
      if ((err as { name?: string }).name !== 'NoSuchUpload') {
        console.error(`[uploads] iptal edilemedi: ${u.id}`, err);
        continue;
      }
    }
    await db.$transaction(async (tx) => {
      // Bu arada tamamlandıysa dokunulmaz
      const { count } = await tx.upload.updateMany({
        where: { id: u.id, status: 'pending' },
        data: { status: 'aborted', finishedAt: new Date() },
      });
      if (count === 0) return;
      await tx.auditLog.create({
        data: {
          projectId: u.folder?.projectId ?? u.record?.projectId ?? null,
          actorId: u.createdById,
          action: 'upload.expire',
          entityType: 'upload',
          entityId: u.id,
        },
      });
      closed++;
    });
  }
  return closed;
}
