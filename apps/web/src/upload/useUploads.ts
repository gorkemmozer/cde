import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import { useCreateFolderTree, useUploaderPorts } from '../api/hooks.js';
import { planFolderUpload, type PlannedFile } from './folder-files.js';
import { createTaskQueue } from './queue.js';
import { uploadFile, UploadCanceledError, xhrPutPart } from './uploader.js';

export interface UploadItem {
  key: string;
  /** Görünen ad; klasör yüklemesinde göreli yol ("Statik/Çelik/a.pdf") */
  name: string;
  size: number;
  uploaded: number;
  status: 'queued' | 'uploading' | 'done' | 'error' | 'canceled';
  error?: string;
  /** Aynı adla doküman vardı: yeni sürüm olarak yüklendi */
  newVersion: boolean;
}

/** Aynı anda yüklenen en fazla dosya; her dosya kendi içinde 4 parçayı paralel gönderir */
export const MAX_PARALLEL_FILES = 3;

interface Job {
  key: string;
  file: File;
  folderId: string;
}

/**
 * Bir klasöre dosya (veya klasör ağacı) yükler; her dosyanın durumunu tutar. Dosyalar kuyruğa
 * girer, aynı anda en fazla `MAX_PARALLEL_FILES` tanesi yüklenir.
 */
export function useUploads(folderId: string) {
  const ports = useUploaderPorts();
  const createTree = useCreateFolderTree();
  const qc = useQueryClient();
  const [items, setItems] = useState<UploadItem[]>([]);
  const [folderError, setFolderError] = useState<string>();
  const controllers = useRef(new Map<string, AbortController>());

  const patch = (key: string, p: Partial<UploadItem>) =>
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i)));

  // Kuyruk bileşen ömrü boyunca bir kez oluşturulur
  const [queue] = useState(() => createTaskQueue(MAX_PARALLEL_FILES));

  const start = useCallback(
    (job: Job) => {
      const ctrl = controllers.current.get(job.key);
      if (!ctrl || ctrl.signal.aborted) {
        controllers.current.delete(job.key); // sırada iptal edildi
        return Promise.resolve();
      }
      patch(job.key, { status: 'uploading' });
      return uploadFile({ ...ports, putPart: xhrPutPart }, job.folderId, job.file, {
        signal: ctrl.signal,
        onSession: (s) => patch(job.key, { newVersion: s.existingDocumentId !== null }),
        onProgress: (uploaded) => patch(job.key, { uploaded }),
      })
        .then(() => {
          patch(job.key, { status: 'done', uploaded: job.file.size });
          void qc.invalidateQueries({ queryKey: ['folders'] });
        })
        .catch((err: unknown) =>
          patch(
            job.key,
            err instanceof UploadCanceledError
              ? { status: 'canceled' }
              : {
                  status: 'error',
                  error: err instanceof Error ? err.message : 'Upload failed',
                },
          ),
        )
        .finally(() => controllers.current.delete(job.key));
    },
    [ports, qc],
  );

  const enqueue = useCallback(
    (jobs: { file: File; folderId: string; label: string }[]) => {
      const added = jobs.map((j) => {
        const key = `${Date.now()}-${Math.random()}`;
        controllers.current.set(key, new AbortController());
        queue.push(() => start({ key, file: j.file, folderId: j.folderId }));
        return {
          key,
          name: j.label,
          size: j.file.size,
          uploaded: 0,
          status: 'queued' as const,
          newVersion: false,
        };
      });
      setItems((list) => [...list, ...added]);
    },
    [queue, start],
  );

  /** Düz dosyalar bu klasöre */
  const add = useCallback(
    (files: File[]) => enqueue(files.map((file) => ({ file, folderId, label: file.name }))),
    [enqueue, folderId],
  );

  /** Klasör ağacı: önce klasörler tek istekte oluşturulur, sonra dosyalar yerlerine yüklenir */
  const addFolder = useCallback(
    async (planned: PlannedFile[]) => {
      setFolderError(undefined);
      const plan = planFolderUpload(planned);
      try {
        const ids = new Map<string, string>([['[]', folderId]]);
        if (plan.dirs.length) {
          const tree = await createTree(folderId, plan.dirs);
          for (const f of tree.folders) ids.set(JSON.stringify(f.path), f.id);
          void qc.invalidateQueries({ queryKey: ['folders'] });
        }
        enqueue(
          plan.files.map((p) => ({
            file: p.file,
            folderId: ids.get(JSON.stringify(p.dirs)) ?? folderId,
            label: [...p.dirs, p.file.name].join('/'),
          })),
        );
        if (plan.invalid.length) {
          setFolderError(
            `Skipped ${plan.invalid.length} ${plan.invalid.length === 1 ? 'item' : 'items'} with invalid names: ${plan.invalid.slice(0, 3).join(', ')}`,
          );
        }
      } catch (err) {
        setFolderError(err instanceof Error ? err.message : "Couldn't create the folders");
      }
    },
    [createTree, enqueue, folderId, qc],
  );

  const cancel = (key: string) => {
    controllers.current.get(key)?.abort();
    // Sıradaki iş başlamadan iptal olur (başladığında atlanır)
    setItems((list) =>
      list.map((i) => (i.key === key && i.status === 'queued' ? { ...i, status: 'canceled' } : i)),
    );
  };
  const clearFinished = () =>
    setItems((list) => list.filter((i) => i.status === 'uploading' || i.status === 'queued'));

  return { items, add, addFolder, folderError, cancel, clearFinished };
}
