import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  HeadObjectCommand,
  UploadPartCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { contentTypeFor, OCTET_STREAM } from '@cde/shared';

/** Dosya deposu işlemleri (orijinal dosyalar bucket'ı). Testte sahtesiyle değiştirilebilir. */
export interface FileStorage {
  createMultipart(key: string, contentType: string): Promise<string>;
  presignPart(key: string, s3UploadId: string, partNumber: number): Promise<string>;
  completeMultipart(
    key: string,
    s3UploadId: string,
    parts: { partNumber: number; etag: string }[],
  ): Promise<void>;
  abortMultipart(key: string, s3UploadId: string): Promise<void>;
  /** Nesnenin boyutu; yoksa null */
  size(key: string): Promise<number | null>;
  delete(key: string): Promise<void>;
  /** Küçük nesneyi belleğe okur (rapor fotoğrafları); `maxBytes`'tan büyükse ya da yoksa null */
  read(key: string, maxBytes: number): Promise<Buffer | null>;
  /** Nesneyi akış olarak okur (ZIP, 2.10c); yoksa null. Akışı çağıran tüketir ya da yok eder */
  stream(key: string): Promise<Readable | null>;
  /** Sunucuda üretilen/açılan küçük dosyayı yazar (BCF içe aktarma ekleri); yüklemeler presigned */
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  presignDownload(key: string, fileName: string): Promise<string>;
  /**
   * Tarayıcıda görüntüleme için (ek olarak indirtmeden). Yanıt türü ve `inline` sabitlenir; S3
   * nesnesinde saklı tür kullanılmaz (stored XSS). Yalnızca `isBrowserViewable` dosyalar için.
   */
  presignView(key: string, fileName: string): Promise<string>;
}

/**
 * İndirme/görüntüleme adresi ömrü: yetki geri alındıktan sonra da adres bu süre çalışır, bu yüzden
 * kısa tutulur. İstemci adresi hemen kullanır (pdf.js ve Fragments dosyayı tek seferde indirir).
 */
export const PRESIGN_TTL_SECONDS = 300;
/** Parça yükleme adresi ömrü: büyük parça yavaş bağlantıda uzun sürebilir */
export const PART_TTL_SECONDS = 3600;

/** RFC 6266: Türkçe karakterli adlar için filename* ve ASCII yedeği. */
export function contentDisposition(fileName: string): string {
  const ascii = fileName
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/**
 * @param s3 API'nin iç adresiyle istemci (oluştur/tamamla/sil)
 * @param publicS3 tarayıcının ulaştığı adresle istemci (yalnızca imzalı URL üretir)
 */
export function createS3Storage(s3: S3Client, publicS3: S3Client, bucket: string): FileStorage {
  return {
    async createMultipart(key, contentType) {
      const r = await s3.send(
        new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: contentType }),
      );
      if (!r.UploadId) throw new Error('S3 returned no UploadId');
      return r.UploadId;
    },
    presignPart: (key, s3UploadId, partNumber) =>
      getSignedUrl(
        publicS3,
        new UploadPartCommand({
          Bucket: bucket,
          Key: key,
          UploadId: s3UploadId,
          PartNumber: partNumber,
        }),
        { expiresIn: PART_TTL_SECONDS },
      ),
    async completeMultipart(key, s3UploadId, parts) {
      await s3.send(
        new CompleteMultipartUploadCommand({
          Bucket: bucket,
          Key: key,
          UploadId: s3UploadId,
          MultipartUpload: {
            Parts: [...parts]
              .sort((a, b) => a.partNumber - b.partNumber)
              .map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })),
          },
        }),
      );
    },
    async abortMultipart(key, s3UploadId) {
      await s3.send(
        new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: s3UploadId }),
      );
    },
    async size(key) {
      try {
        const r = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return r.ContentLength ?? null;
      } catch (err) {
        if ((err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404)
          return null;
        throw err;
      }
    },
    async delete(key) {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
    async put(key, bytes, contentType) {
      await s3.send(
        new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: contentType }),
      );
    },
    async read(key, maxBytes) {
      try {
        const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        if (!r.Body || (r.ContentLength ?? 0) > maxBytes) {
          r.Body?.transformToWebStream()
            .cancel()
            .catch(() => undefined);
          return null;
        }
        return Buffer.from(await r.Body.transformToByteArray());
      } catch (err) {
        if ((err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404)
          return null;
        throw err;
      }
    },
    async stream(key) {
      try {
        const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        if (!r.Body) return null;
        // Node'da gövde zaten Readable (IncomingMessage); değilse web akışından çevrilir
        return r.Body instanceof Readable
          ? r.Body
          : Readable.fromWeb(r.Body.transformToWebStream() as WebReadableStream);
      } catch (err) {
        if ((err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404)
          return null;
        throw err;
      }
    },
    presignDownload: (key, fileName) =>
      getSignedUrl(
        publicS3,
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          ResponseContentDisposition: contentDisposition(fileName),
          ResponseContentType: OCTET_STREAM,
        }),
        { expiresIn: PRESIGN_TTL_SECONDS },
      ),
    presignView: (key, fileName) =>
      getSignedUrl(
        publicS3,
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          ResponseContentType: contentTypeFor(fileName),
          ResponseContentDisposition: 'inline',
        }),
        { expiresIn: PRESIGN_TTL_SECONDS },
      ),
  };
}
