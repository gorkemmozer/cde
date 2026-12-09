// Toplu indirme planı (dilim 2.10c, ADR 0022): seçilen dosyalar ve klasör ağaçları → ZIP girdileri.
// Yetki burada denetlenir; bilet oluşturulurken ve indirme başlarken iki kez çağrılır.
import {
  appendToFileName,
  canFolder,
  safeFileName,
  uniquePath,
  ZIP_LIMITS,
  type NameAttribute,
  type NameDelimiter,
} from '@cde/shared';
import type { PrismaClient } from '@cde/db';
import { requireProjectAccess, projectFolderLevels, type Actor } from '../access/access.js';
import { displayName } from '../access/principals.js';
import { forbidden, HttpError, notFound } from '../http/errors.js';

export interface ZipFileEntry {
  path: string;
  storageKey: string;
  sizeBytes: number;
  versionId: string;
  documentId: string;
  date: Date;
}
export interface ZipPlan {
  files: ZipFileEntry[];
  /** İçi boş klasörler (ZIP'te dizin girdisi) */
  emptyDirs: string[];
  totalBytes: number;
  /** Önerilen ZIP adı (uzantısız) */
  baseName: string;
}

export interface ZipRequest {
  documentIds: string[];
  folderIds: string[];
  nameAttributes: NameAttribute[];
  delimiter: NameDelimiter;
}

/** "1,4 MB" yerine dosya adına uygun "1.4MB" */
export function compactSize(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${i === 0 ? v : v.toFixed(1)}${units[i]}`;
}

const latestVersion = {
  orderBy: { number: 'desc' },
  take: 1,
  include: {
    uploadedBy: { select: { name: true, username: true } },
    attributeValues: { select: { attributeId: true, value: true } },
  },
} as const;

export async function planZip(
  db: PrismaClient,
  actor: Actor,
  projectId: string,
  input: ZipRequest,
): Promise<ZipPlan> {
  const subject = await requireProjectAccess(db, actor, projectId, 'project.read');
  const access = await projectFolderLevels(db, projectId, subject);
  const folders = await db.folder.findMany({
    where: { projectId, deletedAt: null },
    select: { id: true, parentId: true, name: true },
  });
  const byId = new Map(folders.map((f) => [f.id, f]));
  /** Klasörün içeriği görünür mü (yolda kalan klasör değil, çöpte değil) */
  const visible = (id: string) =>
    byId.has(id) &&
    access.traversable.has(id) &&
    !access.hidden.has(id) &&
    (access.levels.get(id) ?? 'none') !== 'none';
  const downloadable = (id: string) => canFolder(access.levels.get(id), 'document.download');

  const used = new Set<string>();
  const files: ZipFileEntry[] = [];
  const emptyDirs: string[] = [];
  const taken = new Set<string>(); // belge kimlikleri: doğrudan seçilen klasördeki kopyasından önce gelir

  // Doğrudan seçilen dosyalar: ZIP kökünde, adına öznitelikler eklenebilir
  const docs = input.documentIds.length
    ? await db.document.findMany({
        where: { id: { in: input.documentIds }, projectId, deletedAt: null },
        include: { versions: latestVersion },
      })
    : [];
  for (const id of new Set(input.documentIds)) {
    const doc = docs.find((d) => d.id === id);
    const version = doc?.versions[0];
    if (!doc || !version || !visible(doc.folderId)) throw notFound('File');
    if (!downloadable(doc.folderId)) throw forbidden();
    const values = input.nameAttributes.map((a) => {
      if (a.kind === 'custom')
        return version.attributeValues.find((v) => v.attributeId === a.id)?.value ?? '';
      switch (a.key) {
        case 'version':
          return `v${version.number}`;
        case 'updatedAt':
          return version.createdAt.toISOString().slice(0, 10);
        case 'updatedBy':
          return displayName(version.uploadedBy);
        case 'size':
          return compactSize(Number(version.sizeBytes));
      }
    });
    // Değerlerdeki geçersiz karakterler de bütün adla birlikte temizlenir
    const name = safeFileName(appendToFileName(doc.name, values, input.delimiter));
    taken.add(doc.id);
    files.push({
      path: uniquePath(used, name),
      storageKey: version.storageKey,
      sizeBytes: Number(version.sizeBytes),
      versionId: version.id,
      documentId: doc.id,
      date: version.createdAt,
    });
  }

  // Seçilen klasörler: alt ağaçlarıyla, klasör adıyla başlayan yollarda
  const children = new Map<string, string[]>();
  for (const f of folders)
    if (f.parentId) children.set(f.parentId, [...(children.get(f.parentId) ?? []), f.id]);
  for (const rootId of new Set(input.folderIds)) {
    const root = byId.get(rootId);
    if (!root || !visible(rootId)) throw notFound('Folder');
    if (!downloadable(rootId)) throw forbidden();
    // Önce ağaç (yollar), sonra tek sorguda belgeler
    const tree: { id: string; path: string; kids: number }[] = [];
    const stack = [{ id: rootId, path: uniquePath(used, safeFileName(root.name)) }];
    while (stack.length) {
      const cur = stack.pop();
      if (!cur) break;
      const kids = (children.get(cur.id) ?? []).filter((k) => visible(k) && downloadable(k));
      tree.push({ ...cur, kids: kids.length });
      for (const k of kids) {
        const f = byId.get(k);
        if (f) stack.push({ id: k, path: uniquePath(used, `${cur.path}/${safeFileName(f.name)}`) });
      }
    }
    const inTree = await db.document.findMany({
      where: { folderId: { in: tree.map((t) => t.id) }, deletedAt: null },
      include: { versions: latestVersion },
      orderBy: { id: 'asc' },
    });
    for (const t of tree) {
      let count = 0;
      for (const doc of inTree) {
        const version = doc.versions[0];
        if (doc.folderId !== t.id || !version || taken.has(doc.id)) continue;
        taken.add(doc.id);
        count++;
        files.push({
          path: uniquePath(used, `${t.path}/${safeFileName(doc.name)}`),
          storageKey: version.storageKey,
          sizeBytes: Number(version.sizeBytes),
          versionId: version.id,
          documentId: doc.id,
          date: version.createdAt,
        });
      }
      if (count === 0 && t.kids === 0) emptyDirs.push(t.path);
    }
  }

  const totalBytes = files.reduce((n, f) => n + f.sizeBytes, 0);
  if (files.length > ZIP_LIMITS.files || totalBytes > ZIP_LIMITS.bytes)
    throw new HttpError(
      400,
      'zip_too_large',
      `At most ${ZIP_LIMITS.files} files and 10 GB can be downloaded at a time (selected: ${files.length} files, ${compactSize(totalBytes)})`,
    );
  if (files.length === 0 && emptyDirs.length === 0)
    throw new HttpError(400, 'nothing_to_download', 'There are no files to download');

  const onlyFolder =
    input.documentIds.length === 0 && input.folderIds.length === 1
      ? byId.get(input.folderIds[0] ?? '')
      : undefined;
  return { files, emptyDirs, totalBytes, baseName: safeFileName(onlyFolder?.name ?? 'Dosyalar') };
}
