import type { DocumentItem, UploadSession } from '@cde/shared';
import { describe, expect, it, vi } from 'vitest';
import { uploadFile, UploadCanceledError, type UploaderPorts } from './uploader.js';

const file = (size: number, name = 'model.ifc') =>
  Object.assign(new Blob([new Uint8Array(size).map((_, i) => i % 251)]), { name });

function fakePorts(session: Partial<UploadSession> = {}, failTimes: Record<number, number> = {}) {
  const puts: { url: string; size: number }[] = [];
  const failures = { ...failTimes };
  const ports: UploaderPorts = {
    start: vi.fn(async () => ({
      uploadId: 'u1',
      partSize: 10,
      partCount: 3,
      existingDocumentId: null,
      ...session,
    })),
    partUrls: vi.fn(async (_id: string, nums: number[]) =>
      nums.map((n) => ({ partNumber: n, url: `https://s3/p${n}` })),
    ),
    complete: vi.fn(async () => ({ id: 'd1' }) as DocumentItem),
    abort: vi.fn(async () => undefined),
    putPart: vi.fn(async (url: string, body: Blob, onProgress: (n: number) => void) => {
      const n = Number(url.split('p').pop());
      if ((failures[n] ?? 0) > 0) {
        failures[n] = (failures[n] ?? 0) - 1;
        throw new Error('ağ');
      }
      onProgress(body.size / 2);
      puts.push({ url, size: body.size });
      return `"etag-${n}"`;
    }),
  };
  return { ports, puts };
}

describe('uploadFile', () => {
  it("dosyayı parçalara böler, son parça kısa; ETag'leri tamamlamaya gönderir", async () => {
    const { ports, puts } = fakePorts();
    const progress: number[] = [];
    await uploadFile(ports, 'f1', file(25), { onProgress: (b) => progress.push(b) });

    expect(ports.start).toHaveBeenCalledWith('f1', {
      fileName: 'model.ifc',
      sizeBytes: 25,
      contentType: 'application/octet-stream',
    });
    expect(puts.map((p) => p.size).sort()).toEqual([10, 10, 5]);
    const parts = vi.mocked(ports.complete).mock.calls[0]?.[1] ?? [];
    expect([...parts].sort((a, b) => a.partNumber - b.partNumber)).toEqual([
      { partNumber: 1, etag: '"etag-1"' },
      { partNumber: 2, etag: '"etag-2"' },
      { partNumber: 3, etag: '"etag-3"' },
    ]);
    expect(progress.at(-1)).toBe(25);
  });

  it("URL'leri partiler halinde ister", async () => {
    const { ports } = fakePorts({ partSize: 1, partCount: 45 });
    await uploadFile(ports, 'f1', file(45), { urlBatch: 20, concurrency: 1 });
    expect(vi.mocked(ports.partUrls).mock.calls.map((c) => c[1].length)).toEqual([20, 20, 5]);
  });

  it('başarısız parçayı tekrar dener', async () => {
    const { ports, puts } = fakePorts({}, { 2: 2 });
    await uploadFile(ports, 'f1', file(25), { retryDelayMs: () => 0 });
    expect(puts).toHaveLength(3);
    expect(ports.complete).toHaveBeenCalledOnce();
  });

  it('deneme hakkı bitince S3 yüklemesini iptal eder ve hatayı iletir', async () => {
    const { ports } = fakePorts({}, { 2: 10 });
    await expect(
      uploadFile(ports, 'f1', file(25), { retries: 2, retryDelayMs: () => 0 }),
    ).rejects.toThrow('ağ');
    expect(ports.abort).toHaveBeenCalledWith('u1');
    expect(ports.complete).not.toHaveBeenCalled();
  });

  it('kullanıcı iptal ederse tamamlamaz, S3 yüklemesini iptal eder', async () => {
    const { ports } = fakePorts();
    const ctrl = new AbortController();
    vi.mocked(ports.putPart).mockImplementation(
      (_u, _b, _p, signal) =>
        new Promise((_, reject) =>
          signal.addEventListener('abort', () => reject(new UploadCanceledError())),
        ),
    );
    const p = uploadFile(ports, 'f1', file(25), { signal: ctrl.signal });
    await vi.waitFor(() => expect(ports.putPart).toHaveBeenCalled());
    ctrl.abort();
    await expect(p).rejects.toBeInstanceOf(UploadCanceledError);
    expect(ports.abort).toHaveBeenCalledWith('u1');
    expect(ports.complete).not.toHaveBeenCalled();
  });
});
