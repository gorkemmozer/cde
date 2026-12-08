import type { DocumentItem, UploadSession } from '@cde/shared';

/** Yükleme çekirdeğinin dış dünyası; testte sahteleriyle değiştirilir. */
/** Dönüş tipi hedefe göre: klasöre yükleme dosya, Issue'ya yükleme ek (`R`) */
export interface UploaderPorts<R = DocumentItem> {
  start(
    folderId: string,
    file: { fileName: string; sizeBytes: number; contentType: string },
  ): Promise<UploadSession>;
  partUrls(uploadId: string, partNumbers: number[]): Promise<{ partNumber: number; url: string }[]>;
  complete(uploadId: string, parts: { partNumber: number; etag: string }[]): Promise<R>;
  abort(uploadId: string): Promise<void>;
  /** Parçayı PUT eder, ETag döner; ilerlemeyi bayt olarak bildirir. */
  putPart(
    url: string,
    body: Blob,
    onProgress: (loadedBytes: number) => void,
    signal: AbortSignal,
  ): Promise<string>;
}

export interface UploadOptions {
  concurrency?: number;
  retries?: number;
  urlBatch?: number;
  onSession?: (session: UploadSession) => void;
  onProgress?: (uploadedBytes: number, totalBytes: number) => void;
  signal?: AbortSignal;
  /** Denemeler arası bekleme (test için kısaltılabilir) */
  retryDelayMs?: (attempt: number) => number;
}

export class UploadCanceledError extends Error {
  constructor() {
    super('Upload cancelled');
    this.name = 'UploadCanceledError';
  }
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new UploadCanceledError());
    });
  });

/**
 * Bir dosyayı presigned multipart ile yükler (bkz. docs/adr/0009). Parçalar `concurrency`
 * kadar paralel gider, URL'ler `urlBatch`'lik partilerle istenir, başarısız parça
 * `retries` kez tekrar denenir. İptalde S3 yüklemesi de iptal edilir.
 */
export async function uploadFile<R = DocumentItem>(
  ports: UploaderPorts<R>,
  /** Hedef: klasör kimliği (dosya) veya Issue kimliği (ek) – `ports.start`'a iletilir */
  folderId: string,
  file: Blob & { name: string },
  {
    concurrency = 4,
    retries = 3,
    urlBatch = 20,
    onSession,
    onProgress,
    signal,
    retryDelayMs = (a) => 1000 * 2 ** a,
  }: UploadOptions = {},
): Promise<R> {
  if (signal?.aborted) throw new UploadCanceledError();
  const session = await ports.start(folderId, {
    fileName: file.name,
    sizeBytes: file.size,
    contentType: file.type || 'application/octet-stream',
  });
  onSession?.(session);

  const loaded = new Map<number, number>();
  const report = () =>
    onProgress?.(
      [...loaded.values()].reduce((a, b) => a + b, 0),
      file.size,
    );
  const urls = new Map<number, string>();
  const etags: { partNumber: number; etag: string }[] = [];
  const queue = Array.from({ length: session.partCount }, (_, i) => i + 1);
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort);

  const urlFor = async (partNumber: number) => {
    if (!urls.has(partNumber)) {
      // İstenen parça + kuyrukta sıradaki URL'siz parçalar; toplam `urlBatch`
      const batch = [partNumber, ...queue.filter((n) => !urls.has(n) && n !== partNumber)].slice(
        0,
        urlBatch,
      );
      for (const p of await ports.partUrls(session.uploadId, batch)) {
        urls.set(p.partNumber, p.url);
      }
    }
    return urls.get(partNumber) as string;
  };

  const sendPart = async (partNumber: number) => {
    const body = file.slice((partNumber - 1) * session.partSize, partNumber * session.partSize);
    for (let attempt = 0; ; attempt++) {
      try {
        const etag = await ports.putPart(
          await urlFor(partNumber),
          body,
          (bytes) => {
            loaded.set(partNumber, bytes);
            report();
          },
          controller.signal,
        );
        loaded.set(partNumber, body.size);
        report();
        etags.push({ partNumber, etag });
        return;
      } catch (err) {
        if (controller.signal.aborted) throw new UploadCanceledError();
        if (attempt >= retries) throw err;
        loaded.set(partNumber, 0);
        urls.delete(partNumber); // süresi dolmuş olabilir
        await sleep(retryDelayMs(attempt), controller.signal);
      }
    }
  };

  const worker = async () => {
    for (let n = queue.shift(); n !== undefined; n = queue.shift()) await sendPart(n);
  };

  try {
    await Promise.all(Array.from({ length: Math.min(concurrency, session.partCount) }, worker));
    if (controller.signal.aborted) throw new UploadCanceledError();
    return await ports.complete(session.uploadId, etags);
  } catch (err) {
    controller.abort();
    await ports.abort(session.uploadId).catch(() => undefined);
    throw controller.signal.aborted && signal?.aborted ? new UploadCanceledError() : err;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Tarayıcıda parça gönderimi: XHR (fetch yükleme ilerlemesi vermez). */
export function xhrPutPart(
  url: string,
  body: Blob,
  onProgress: (n: number) => void,
  signal: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      const etag = xhr.getResponseHeader('etag');
      if (xhr.status >= 200 && xhr.status < 300 && etag) resolve(etag);
      else
        reject(
          new Error(`A part of the file couldn't be uploaded (HTTP ${xhr.status}). Try again.`),
        );
    };
    xhr.onerror = () => reject(new Error('Upload stopped. Check your connection and try again.'));
    xhr.onabort = () => reject(new UploadCanceledError());
    signal.addEventListener('abort', () => xhr.abort());
    xhr.send(body);
  });
}
