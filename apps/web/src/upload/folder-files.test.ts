import { describe, expect, it } from 'vitest';
import { fromEntries, fromInputFiles, planFolderUpload } from './folder-files.js';

const file = (name: string, relative = '') => {
  const f = new File(['x'], name);
  Object.defineProperty(f, 'webkitRelativePath', { value: relative });
  return f;
};

describe('klasör yükleme planı', () => {
  it('webkitRelativePath klasör yoluna çevrilir', () => {
    const planned = fromInputFiles([
      file('a.pdf', 'Proje/Statik/a.pdf'),
      file('b.pdf', 'Proje/b.pdf'),
    ]);
    expect(planned.map((p) => p.dirs)).toEqual([['Proje', 'Statik'], ['Proje']]);
  });

  it('benzersiz klasör yolları sığdan derine; sistem dosyaları ve geçersiz adlar atlanır', () => {
    const plan = planFolderUpload([
      { file: file('a.pdf'), dirs: ['P', 'S'] },
      { file: file('b.pdf'), dirs: ['P'] },
      { file: file('c.pdf'), dirs: ['P', 'S'] },
      { file: file('.DS_Store'), dirs: ['P'] },
      { file: file('Thumbs.db'), dirs: ['P', 'S'] },
      { file: file('d.pdf'), dirs: ['P', 'kötü:ad'] },
      { file: file('kok.pdf'), dirs: [] },
    ]);
    expect(plan.dirs).toEqual([['P'], ['P', 'S']]);
    expect(plan.files.map((f) => f.file.name)).toEqual(['a.pdf', 'b.pdf', 'c.pdf', 'kok.pdf']);
    expect(plan.invalid).toEqual(['P/kötü:ad/d.pdf']);
  });

  it('sürüklenen klasör ağacı gezilir; readEntries birden çok parti döndürebilir', async () => {
    const fileEntry = (name: string) => ({
      isFile: true,
      isDirectory: false,
      name,
      file: (ok: (f: File) => void) => ok(file(name)),
    });
    const dirEntry = (name: string, batches: unknown[][]) => ({
      isFile: false,
      isDirectory: true,
      name,
      createReader: () => {
        const queue = [...batches, []];
        return { readEntries: (ok: (e: unknown[]) => void) => ok(queue.shift() ?? []) };
      },
    });
    const root = dirEntry('Proje', [
      [fileEntry('a.pdf'), dirEntry('Alt', [[fileEntry('b.pdf')]])],
      [fileEntry('c.pdf')],
    ]);
    const planned = await fromEntries([
      root as unknown as FileSystemEntry,
      fileEntry('d.pdf') as unknown as FileSystemEntry,
    ]);
    expect(planned.map((p) => [...p.dirs, p.file.name].join('/'))).toEqual([
      'Proje/a.pdf',
      'Proje/Alt/b.pdf',
      'Proje/c.pdf',
      'd.pdf',
    ]);
  });
});
