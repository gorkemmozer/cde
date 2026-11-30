import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import { queryKeys, useUploaderPorts } from '../api/hooks.js';
import { uploadFile, UploadCanceledError, xhrPutPart } from './uploader.js';

export interface UploadItem {
  key: string;
  name: string;
  size: number;
  uploaded: number;
  status: 'uploading' | 'done' | 'error' | 'canceled';
  error?: string;
  /** Aynı adla doküman vardı: yeni sürüm olarak yüklendi */
  newVersion: boolean;
}

/** Bir klasöre birden çok dosyayı yükler ve her birinin durumunu tutar. */
export function useUploads(folderId: string) {
  const ports = useUploaderPorts();
  const qc = useQueryClient();
  const [items, setItems] = useState<UploadItem[]>([]);
  const controllers = useRef(new Map<string, AbortController>());

  const patch = (key: string, p: Partial<UploadItem>) =>
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i)));

  const add = useCallback(
    (files: File[]) => {
      for (const file of files) {
        const key = `${Date.now()}-${Math.random()}`;
        const ctrl = new AbortController();
        controllers.current.set(key, ctrl);
        setItems((list) => [
          ...list,
          {
            key,
            name: file.name,
            size: file.size,
            uploaded: 0,
            status: 'uploading',
            newVersion: false,
          },
        ]);
        uploadFile({ ...ports, putPart: xhrPutPart }, folderId, file, {
          signal: ctrl.signal,
          onSession: (s) => patch(key, { newVersion: s.existingDocumentId !== null }),
          onProgress: (uploaded) => patch(key, { uploaded }),
        })
          .then(() => {
            patch(key, { status: 'done', uploaded: file.size });
            void qc.invalidateQueries({ queryKey: queryKeys.folder(folderId) });
          })
          .catch((err: unknown) =>
            patch(
              key,
              err instanceof UploadCanceledError
                ? { status: 'canceled' }
                : {
                    status: 'error',
                    error: err instanceof Error ? err.message : 'Yükleme başarısız',
                  },
            ),
          )
          .finally(() => controllers.current.delete(key));
      }
    },
    [folderId, ports, qc],
  );

  const cancel = (key: string) => controllers.current.get(key)?.abort();
  const clearFinished = () => setItems((list) => list.filter((i) => i.status === 'uploading'));

  return { items, add, cancel, clearFinished };
}
