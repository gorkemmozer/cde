import type { ConvertJob, DerivativeKind } from '@cde/shared';
import { Prisma, type PrismaClient } from '@cde/db';
import type { ObjectStore } from '../storage.js';

export type Converter = (source: Uint8Array) => Promise<Uint8Array>;

export interface ProcessDeps {
  db: PrismaClient;
  store: ObjectStore;
  buckets: { files: string; derivatives: string };
  converters: Partial<
    Record<
      DerivativeKind,
      {
        convert: Converter;
        fileName: string;
        contentType: string;
        /** Çıktıdan türev yan bilgisi (ör. Fragments koordinatları) */
        meta?: (output: Uint8Array) => Promise<Record<string, unknown>>;
      }
    >
  >;
  log?: (msg: string) => void;
}

/** Türev anahtarı sürüme bağlı; yeniden işleme üzerine yazar (ADR 0006/0009). */
export const derivativeKey = (versionId: string, fileName: string) =>
  `derivatives/${versionId}/${fileName}`;

/**
 * Bir dönüştürme işini yürütür. Idempotent: aynı (sürüm, tür) tekrar işlenebilir.
 * Başarısızlıkta son deneme değilse türev "pending"e döner ve hata fırlatılır (BullMQ tekrar dener);
 * son denemede "failed" olarak işaretlenir.
 */
export async function processConvert(
  deps: ProcessDeps,
  job: ConvertJob,
  opts: { finalAttempt: boolean },
) {
  const { db, store, buckets } = deps;
  const where = { versionId_kind: { versionId: job.versionId, kind: job.kind } };
  const derivative = await db.derivative.findUnique({
    where,
    include: { version: { select: { storageKey: true } } },
  });
  if (!derivative) {
    deps.log?.(`no derivative (the version may be deleted): ${job.kind} ${job.versionId}`);
    return { skipped: true as const };
  }
  const converter = deps.converters[job.kind];
  if (!converter) throw new Error(`no converter for this kind: ${job.kind}`);

  await db.derivative.update({
    where,
    data: { status: 'processing', attempts: { increment: 1 }, error: null },
  });
  try {
    const t0 = performance.now();
    const source = await store.get(buckets.files, derivative.version.storageKey);
    const output = await converter.convert(source);
    const key = derivativeKey(job.versionId, converter.fileName);
    await store.put(buckets.derivatives, key, output, converter.contentType);
    const meta = converter.meta ? await converter.meta(output) : undefined;
    await db.derivative.update({
      where,
      data: {
        status: 'ready',
        storageKey: key,
        error: null,
        ...(meta && { meta: meta as Prisma.InputJsonObject }),
      },
    });
    deps.log?.(
      `ready: ${job.kind} ${job.versionId} (${source.length} → ${output.length} bytes, ${Math.round(performance.now() - t0)} ms)`,
    );
    return { skipped: false as const, key, bytes: output.length };
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 1000);
    await db.derivative.update({
      where,
      data: { status: opts.finalAttempt ? 'failed' : 'pending', error: message },
    });
    throw err;
  }
}

/**
 * Yan bilgisi olmayan hazır türevleri tamamlar (2.7'den önce dönüştürülenler). Her çağrıda en çok
 * `limit` türev; hata türevi bozmaz, sonraki taramada yeniden denenir.
 */
export async function backfillDerivativeMeta(deps: ProcessDeps, limit = 5) {
  const { db, store, buckets } = deps;
  const kinds = (Object.keys(deps.converters) as DerivativeKind[]).filter(
    (k) => deps.converters[k]?.meta,
  );
  const rows = await db.derivative.findMany({
    where: { kind: { in: kinds }, status: 'ready', meta: { equals: Prisma.DbNull } },
    select: { id: true, kind: true, storageKey: true },
    take: limit,
  });
  let done = 0;
  for (const row of rows) {
    const meta = deps.converters[row.kind]?.meta;
    if (!meta || !row.storageKey) continue;
    try {
      const output = await store.get(buckets.derivatives, row.storageKey);
      await db.derivative.update({
        where: { id: row.id },
        data: { meta: (await meta(output)) as Prisma.InputJsonObject },
      });
      done++;
    } catch (err) {
      deps.log?.(
        `could not compute metadata: ${row.id}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  return done;
}
