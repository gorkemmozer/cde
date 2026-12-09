import {
  AbortMultipartUploadCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { WorkerConfig } from './config.js';

export interface ObjectStore {
  get(bucket: string, key: string): Promise<Uint8Array>;
  put(bucket: string, key: string, body: Uint8Array, contentType: string): Promise<void>;
  abortMultipart(bucket: string, key: string, s3UploadId: string): Promise<void>;
}

/** CLAUDE.md: forcePathStyle + requestChecksumCalculation WHEN_REQUIRED (SeaweedFS). */
export function createS3(config: WorkerConfig): S3Client {
  return new S3Client({
    endpoint: config.S3_ENDPOINT,
    region: config.S3_REGION,
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    credentials: { accessKeyId: config.S3_ACCESS_KEY, secretAccessKey: config.S3_SECRET_KEY },
  });
}

export function createObjectStore(s3: S3Client): ObjectStore {
  return {
    async get(bucket, key) {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!r.Body) throw new Error(`Empty object: ${bucket}/${key}`);
      return r.Body.transformToByteArray();
    },
    async put(bucket, key, body, contentType) {
      await s3.send(
        new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }),
      );
    },
    async abortMultipart(bucket, key, s3UploadId) {
      await s3.send(
        new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: s3UploadId }),
      );
    },
  };
}
