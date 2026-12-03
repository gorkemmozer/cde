// IFC → Fragments dönüştürme – gerçek PostgreSQL, SeaweedFS ve web-ifc ile.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createPrisma } from '@cde/db';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../config.js';
import { createObjectStore, createS3 } from '../storage.js';
import { fragmentsMeta, ifcToFragments } from './ifc.js';
import { Prisma } from '@cde/db';
import {
  backfillDerivativeMeta,
  derivativeKey,
  processConvert,
  type ProcessDeps,
} from './process.js';
import { sweepPending } from './sweep.js';

const config = loadConfig();
const db = createPrisma(config.DATABASE_URL);
const s3 = createS3(config);
const store = createObjectStore(s3);
const run = randomUUID().slice(0, 8);
const IFC = new Uint8Array(
  readFileSync(new URL('../../../../samples/BULGARYBAR_2026-07-10.ifc', import.meta.url)),
);
const deps: ProcessDeps = {
  db,
  store,
  buckets: { files: config.S3_BUCKET_FILES, derivatives: config.S3_BUCKET_DERIVATIVES },
  converters: {
    fragments: {
      convert: (b) => ifcToFragments(b),
      fileName: 'model.frag',
      contentType: 'application/octet-stream',
      meta: fragmentsMeta,
    },
  },
};
let userId: string;
let projectId: string;

/** Dosyayı S3'e koyup sürüm + bekleyen Fragments türevi oluşturur. */
async function makeVersion(name: string, bytes: Uint8Array) {
  const folder = await db.folder.findFirstOrThrow({ where: { projectId, parentId: null } });
  const storageKey = `projects/${projectId}/uploads/${randomUUID()}/${name}`;
  await store.put(config.S3_BUCKET_FILES, storageKey, bytes, 'application/octet-stream');
  const doc = await db.document.create({
    data: { projectId, folderId: folder.id, name, createdById: userId },
  });
  return db.version.create({
    data: {
      documentId: doc.id,
      number: 1,
      storageKey,
      sizeBytes: BigInt(bytes.length),
      contentType: 'application/octet-stream',
      uploadedById: userId,
      derivatives: { create: [{ kind: 'fragments' }] },
    },
  });
}
const derivative = (versionId: string) =>
  db.derivative.findUniqueOrThrow({ where: { versionId_kind: { versionId, kind: 'fragments' } } });

beforeAll(async () => {
  userId = (await db.user.create({ data: { keycloakSub: `wk-${run}`, username: `wk-${run}` } })).id;
  projectId = (
    await db.project.create({
      data: {
        name: 'Worker testi',
        code: `WK-${run}`,
        createdById: userId,
        folders: { create: { name: 'Kök', createdById: userId } },
      },
    })
  ).id;
});

afterAll(async () => {
  await db.project.delete({ where: { id: projectId } });
  await db.user.delete({ where: { id: userId } });
  await db.$disconnect();
  s3.destroy();
});

describe('IFC → Fragments', () => {
  it("gerçek Tekla IFC dönüştürülür: türev hazır, .frag S3'te", async () => {
    const v = await makeVersion('BULGARYBAR.ifc', IFC);
    const r = await processConvert(
      deps,
      { versionId: v.id, kind: 'fragments' },
      { finalAttempt: false },
    );
    expect(r).toMatchObject({ skipped: false, key: derivativeKey(v.id, 'model.frag') });
    const d = await derivative(v.id);
    expect(d).toMatchObject({
      status: 'ready',
      storageKey: derivativeKey(v.id, 'model.frag'),
      error: null,
      attempts: 1,
    });
    const frag = await store.get(config.S3_BUCKET_DERIVATIVES, d.storageKey ?? '');
    expect(frag.length).toBeGreaterThan(1000);
    expect(frag.length).toBeLessThan(IFC.length); // Fragments sıkıştırılmış (spike: ~1/5)
    // Koordinatlar (2.7, BCF): ölçülen örnekle aynı (roadmap §5.32)
    const coords = (d.meta as { coordinates: number[] }).coordinates;
    expect(coords.slice(0, 3).map((v) => +v.toFixed(3))).toEqual([0.65, -4.56, 3.55]);
  });

  it('yan bilgisi olmayan hazır türev geriye dönük tamamlanır', async () => {
    const v = await makeVersion('eski.ifc', IFC);
    await processConvert(deps, { versionId: v.id, kind: 'fragments' }, { finalAttempt: false });
    await db.derivative.update({
      where: { versionId_kind: { versionId: v.id, kind: 'fragments' } },
      data: { meta: Prisma.DbNull },
    });
    await backfillDerivativeMeta(deps, 1000);
    expect((await derivative(v.id)).meta).toMatchObject({ coordinates: expect.any(Array) });
  });

  it('aynı iş tekrar çalıştırılabilir (idempotent): aynı anahtar, yine hazır', async () => {
    const v = await makeVersion('tekrar.ifc', IFC);
    await processConvert(deps, { versionId: v.id, kind: 'fragments' }, { finalAttempt: false });
    await processConvert(deps, { versionId: v.id, kind: 'fragments' }, { finalAttempt: false });
    expect(await derivative(v.id)).toMatchObject({
      status: 'ready',
      attempts: 2,
      storageKey: derivativeKey(v.id, 'model.frag'),
    });
  });

  it('bozuk IFC: ara denemede bekliyor, son denemede hata mesajıyla başarısız', async () => {
    const v = await makeVersion('bozuk.ifc', new TextEncoder().encode('bu bir IFC değil'));
    await expect(
      processConvert(deps, { versionId: v.id, kind: 'fragments' }, { finalAttempt: false }),
    ).rejects.toThrow();
    expect((await derivative(v.id)).status).toBe('pending');
    await expect(
      processConvert(deps, { versionId: v.id, kind: 'fragments' }, { finalAttempt: true }),
    ).rejects.toThrow();
    const d = await derivative(v.id);
    expect(d.status).toBe('failed');
    expect(d.error).toBeTruthy();
  });

  it('süredir bekleyen türevler yeniden kuyruğa alınır', async () => {
    const v = await makeVersion('unutulmus.ifc', IFC);
    await db.derivative.update({
      where: { versionId_kind: { versionId: v.id, kind: 'fragments' } },
      data: { updatedAt: new Date(Date.now() - 10 * 60_000) },
    });
    const enqueue = vi.fn(async () => undefined);
    await sweepPending(db, enqueue);
    expect(enqueue).toHaveBeenCalledWith({ versionId: v.id, kind: 'fragments' });
  });

  it('çok uzun süredir işleniyor görünen türev de yeniden kuyruğa alınır', async () => {
    const v = await makeVersion('takili.ifc', IFC);
    await db.derivative.update({
      where: { versionId_kind: { versionId: v.id, kind: 'fragments' } },
      data: { status: 'processing', updatedAt: new Date(Date.now() - 2 * 60 * 60_000) },
    });
    const enqueue = vi.fn(async () => undefined);
    await sweepPending(db, enqueue);
    expect(enqueue).toHaveBeenCalledWith({ versionId: v.id, kind: 'fragments' });
  });
});
