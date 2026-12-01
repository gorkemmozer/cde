// Klasör yükleme (dilim 1.7d): seçilen veya sürüklenen klasörden dosyaları ve göreli yollarını çıkarır.
import { fileNameSchema, folderNameSchema } from '@cde/shared';

/** İşletim sisteminin klasörlere bıraktığı, yüklenmeyen dosyalar */
const IGNORED = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

export interface PlannedFile {
  file: File;
  /** Hedef klasörün altındaki klasör yolu (boş = doğrudan hedef) */
  dirs: string[];
}

export interface FolderPlan {
  files: PlannedFile[];
  /** Oluşturulması gereken (veya var olan) benzersiz klasör yolları, sığdan derine */
  dirs: string[][];
  /** Adı geçersiz olduğu için atlanan öğeler ("Klasör/ad") */
  invalid: string[];
}

export function planFolderUpload(files: PlannedFile[]): FolderPlan {
  const valid: PlannedFile[] = [];
  const invalid: string[] = [];
  const dirs = new Map<string, string[]>();
  for (const f of files) {
    if (IGNORED.has(f.file.name.toLowerCase())) continue;
    const ok =
      fileNameSchema.safeParse(f.file.name).success &&
      f.dirs.every((d) => folderNameSchema.safeParse(d).success);
    if (!ok) {
      invalid.push([...f.dirs, f.file.name].join('/'));
      continue;
    }
    valid.push(f);
    if (f.dirs.length) dirs.set(JSON.stringify(f.dirs), f.dirs);
  }
  return {
    files: valid,
    dirs: [...dirs.values()].sort((a, b) => a.length - b.length),
    invalid,
  };
}

/** `<input webkitdirectory>` seçimi: `webkitRelativePath` = "Klasör/alt/ad.pdf" */
export function fromInputFiles(files: File[]): PlannedFile[] {
  return files.map((file) => {
    const parts = (file.webkitRelativePath || file.name).split('/').filter(Boolean);
    return { file, dirs: parts.slice(0, -1) };
  });
}

/** Sürükle-bırak: klasör girdileri özyinelemeli gezilir (readEntries her çağrıda bir parti döner) */
export async function fromEntries(entries: FileSystemEntry[]): Promise<PlannedFile[]> {
  const out: PlannedFile[] = [];
  const walk = async (entry: FileSystemEntry, dirs: string[]): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject),
      );
      out.push({ file, dirs });
      return;
    }
    if (!entry.isDirectory) return;
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const path = [...dirs, entry.name];
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
        reader.readEntries(resolve, reject),
      );
      if (batch.length === 0) break;
      for (const child of batch) await walk(child, path);
    }
  };
  for (const e of entries) await walk(e, []);
  return out;
}

/** Bırakılan öğelerde klasör var mı? Yoksa düz dosya yüklemesi yeterli. */
export function droppedEntries(items: DataTransferItemList): FileSystemEntry[] | null {
  const entries = [...items]
    .filter((i) => i.kind === 'file')
    .map((i) => i.webkitGetAsEntry())
    .filter((e): e is FileSystemEntry => e !== null);
  return entries.some((e) => e.isDirectory) ? entries : null;
}
