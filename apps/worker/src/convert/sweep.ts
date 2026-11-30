import type { ConvertJob } from '@cde/shared';
import type { PrismaClient } from '@cde/db';

/**
 * Kuyruğa eklenememiş veya kaybolmuş işleri yeniden kuyruklar: belirli süredir "pending" duran
 * ya da çok uzun süredir "processing" kalan türevler. İş kimliği sabit olduğu için zaten kuyruktaki iş tekrar eklenmez.
 */
export async function sweepPending(
  db: PrismaClient,
  enqueue: (job: ConvertJob) => Promise<void>,
  olderThanMs = 2 * 60_000,
  stuckProcessingMs = 60 * 60_000,
) {
  const stale = await db.derivative.findMany({
    where: {
      OR: [
        { status: 'pending', updatedAt: { lt: new Date(Date.now() - olderThanMs) } },
        // İşleyen worker çöktüyse ve iş BullMQ'dan da kaybolduysa (takılan iş kurtarması dışında)
        { status: 'processing', updatedAt: { lt: new Date(Date.now() - stuckProcessingMs) } },
      ],
    },
    select: { versionId: true, kind: true },
    take: 500,
  });
  for (const d of stale) await enqueue({ versionId: d.versionId, kind: d.kind });
  return stale.length;
}
