import type { Issue, Rfi, SearchResult } from '@cde/shared';
import { describe, expect, it } from 'vitest';
import { PALETTE_GROUP_LIMIT, paletteResults, type PaletteInput } from './palette.js';

const P = '0193a5b0-0000-7000-8000-0000000000a1';
const base: PaletteInput = {
  q: '',
  projectId: P,
  projectCode: 'BGK-24',
  pages: [
    { to: `/projects/${P}`, label: 'Files', icon: 'folder' },
    { to: `/projects/${P}/issues`, label: 'Issues', icon: 'issue' },
  ],
  projects: [
    { id: P, name: 'Gölköy Konutları', code: 'BGK-24' },
    { id: 'p2', name: 'Işıklar Kampüsü', code: 'ISK-01' },
  ],
};
const issue = (n: number, title: string) => ({ id: `i${n}`, number: n, title }) as Issue;
const rfi = (n: number, title: string) => ({ id: `r${n}`, number: n, title }) as Rfi;
const titles = (input: PaletteInput) =>
  paletteResults(input).map((g) => [g.title, g.items.map((i) => i.label)]);

describe('komut paleti sonuçları', () => {
  it('boş aramada sayfalar ve diğer projeler; bulunulan proje listelenmez', () => {
    expect(titles(base)).toEqual([['Go to', ['Files', 'Issues', 'Işıklar Kampüsü']]]);
  });

  it('Türkçe aksansız eşleşir ("isik" → Işıklar); tek karakterde sunucu araması yok', () => {
    expect(titles({ ...base, q: 'isik' })).toEqual([
      ['Go to', ['Işıklar Kampüsü']],
      ['Search', ['Search all files for “isik”']],
    ]);
    const one = paletteResults({ ...base, q: 'k', issues: [issue(1, 'Kolon')] });
    expect(one.some((g) => g.title === 'Issues')).toBe(false);
  });

  it('dosya, Issue, RFI ve kişi grupları adresleriyle; numara mono meta', () => {
    const files: SearchResult = {
      truncated: false,
      folders: [
        {
          folder: {
            id: 'f1',
            name: 'Kolon detayları',
          } as SearchResult['folders'][number]['folder'],
          path: [
            { id: 'root', name: 'Proje' },
            { id: 'f1', name: 'Kolon detayları' },
          ],
        },
      ],
      documents: [
        {
          document: {
            id: 'd1',
            folderId: 'f1',
            name: 'S-210 KOLON.pdf',
            latestVersion: { number: 2 },
          } as SearchResult['documents'][number]['document'],
          path: [],
        },
      ],
    };
    const groups = paletteResults({
      ...base,
      q: 'kolon',
      files,
      issues: [issue(128, 'Kolon C4 pas payı'), issue(7, 'Çatı')],
      rfis: [rfi(3, 'KOLON donatısı')],
      members: [{ userId: 'u1', name: 'Kolonya Ali', username: 'ali' }],
    });
    expect(groups.map((g) => g.title)).toEqual(['Files', 'Issues', 'RFIs', 'People', 'Search']);
    const all = groups.flatMap((g) => g.items);
    expect(all.find((i) => i.id === 'folder:f1')?.to).toBe(`/projects/${P}/folders/f1`);
    // The folder's own name is not repeated in its location.
    expect(all.find((i) => i.id === 'folder:f1')?.meta).toBe('Proje');
    expect(all.find((i) => i.id === 'document:d1')).toMatchObject({
      meta: 'v2',
      to: `/projects/${P}/folders/f1`,
    });
    expect(all.find((i) => i.id === 'issue:i128')).toMatchObject({
      meta: '#128',
      to: `/projects/${P}/issues/i128`,
    });
    expect(all.some((i) => i.id === 'issue:i7')).toBe(false);
    expect(all.find((i) => i.id === 'rfi:r3')?.to).toBe(`/projects/${P}/rfis/r3`);
    expect(all.find((i) => i.id === 'search-all')?.to).toBe(`/projects/${P}/search?q=kolon`);
  });

  it('her grup en çok sınır kadar; proje dışında yalnızca sayfa/proje atlama', () => {
    const many = Array.from({ length: 9 }, (_, n) => issue(n + 1, `Kolon ${n + 1}`));
    const issues = paletteResults({ ...base, q: 'kolon', issues: many }).find(
      (g) => g.title === 'Issues',
    );
    expect(issues?.items).toHaveLength(PALETTE_GROUP_LIMIT);
    expect(titles({ ...base, projectId: null, pages: [], q: 'kolon', issues: many })).toEqual([]);
  });
});
