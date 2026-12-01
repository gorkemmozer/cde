// Yarım kalan yüklemelerin temizlenmesi (dilim 1.8a) – gerçek PostgreSQL ve SeaweedFS ile.
import { randomUUID } from 'node:crypto';
import { CreateMultipartUploadCommand, ListMultipartUploadsCommand } from '@aws-sdk/client-s3';
import { createPrisma } from '@cde/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';
import { createObjectStore, createS3 } from '../storage.js';
import { STALE_UPLOAD_MS, sweepStaleUploads } from './sweep.js';

const config = loadConfig();
const db = createPrisma(config.DATABASE_URL);
const s3 = createS3(config);
const store = createObjectStore(s3);
const bucket = config.S3_BUCKET_FILES;
const abort = (key: string, id: string) => store.abortMultipart(bucket, key, id);
const run = randomUUID().slice(0, 8);
let userId: string;
let projectId: string;
let folderId: string;

/** S3'te gerçek bir multipart başlatıp `uploads` kaydı oluşturur */
async function pendingUpload(ageMs: number, s3UploadId?: string) {
  const storageKey = `projects/${projectId}/uploads/${randomUUID()}/yarim.pdf`;
  const id =
    s3UploadId ??
    (await s3.send(new CreateMultipartUploadCommand({ Bucket: bucket, Key: storageKey })))
      .UploadId ??
    '';
  return db.upload.create({
    data: {
      folderId,
      fileName: 'yarim.pdf',
      sizeBytes: 10n,
      contentType: 'application/pdf',
      partSize: 16 * 1024 * 1024,
      s3UploadId: id,
      storageKey,
      createdById: userId,
      createdAt: new Date(Date.now() - ageMs),
    },
  });
}
const s3Pending = async (key: string) =>
  ((await s3.send(new ListMultipartUploadsCommand({ Bucket: bucket, Prefix: key }))).Uploads ?? [])
    .length;

beforeAll(async () => {
  userId = (await db.user.create({ data: { keycloakSub: `up-${run}`, username: `up-${run}` } })).id;
  const project = await db.project.create({
    data: {
      name: 'Yükleme temizliği',
      code: `UP-${run}`,
      createdById: userId,
      folders: { create: { name: 'Kök', createdById: userId } },
    },
    include: { folders: true },
  });
  projectId = project.id;
  folderId = project.folders[0]?.id ?? '';
});

afterAll(async () => {
  await db.project.delete({ where: { id: projectId } });
  await db.auditLog.deleteMany({ where: { actorId: userId } });
  await db.user.delete({ where: { id: userId } });
  await db.$disconnect();
  s3.destroy();
});

describe('yarım kalan yüklemeler', () => {
  it('süresi geçen yükleme S3’te iptal edilir, kayıt kapanır ve işlem kaydı yazılır', async () => {
    const old = await pendingUpload(STALE_UPLOAD_MS + 60_000);
    const fresh = await pendingUpload(60_000);
    expect(await s3Pending(old.storageKey)).toBe(1);

    expect(await sweepStaleUploads(db, abort)).toBeGreaterThanOrEqual(1);

    expect(await db.upload.findUniqueOrThrow({ where: { id: old.id } })).toMatchObject({
      status: 'aborted',
    });
    expect(await s3Pending(old.storageKey)).toBe(0);
    expect(await db.auditLog.count({ where: { action: 'upload.expire', entityId: old.id } })).toBe(
      1,
    );
    // Yeni yükleme dokunulmadan kalır
    expect((await db.upload.findUniqueOrThrow({ where: { id: fresh.id } })).status).toBe('pending');
    await abort(fresh.storageKey, fresh.s3UploadId);
  });

  it('S3’te artık olmayan yükleme de kapanır', async () => {
    const gone = await pendingUpload(STALE_UPLOAD_MS + 60_000, 'olmayan-yukleme');
    await sweepStaleUploads(db, abort);
    expect((await db.upload.findUniqueOrThrow({ where: { id: gone.id } })).status).toBe('aborted');
  });
});
