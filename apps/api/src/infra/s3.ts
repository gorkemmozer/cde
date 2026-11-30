import { S3Client } from '@aws-sdk/client-s3';
import type { Config } from '../config.js';

/**
 * S3 istemcisi (SeaweedFS). `requestChecksumCalculation: 'WHEN_REQUIRED'` zorunlu:
 * aksi halde presigned yüklemeler `400 BadDigest` verir (bkz. docs/adr/0003).
 */
export function createS3(config: Config): S3Client {
  return new S3Client({
    endpoint: config.S3_ENDPOINT,
    region: config.S3_REGION,
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    credentials: { accessKeyId: config.S3_ACCESS_KEY, secretAccessKey: config.S3_SECRET_KEY },
  });
}
