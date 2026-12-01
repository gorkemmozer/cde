import { describe, expect, it } from 'vitest';
import { searchKey, searchQuerySchema } from './search.js';

describe('searchKey', () => {
  it.each([
    ['Çelik Detay.pdf', 'celik detay.pdf'],
    ['ÇELİK', 'celik'],
    ['ISI YALITIMI', 'isi yalitimi'],
    ['ısı', 'isi'],
    ['Şantiye Ölçüm Ğ', 'santiye olcum g'],
    ['Zemin Kat Planı (Rev-3)', 'zemin kat plani (rev-3)'],
  ])('"%s" → "%s"', (input, expected) => {
    expect(searchKey(input)).toBe(expected);
  });

  it('aynı kelimenin farklı yazımları aynı anahtara iner', () => {
    expect(new Set(['Çelik', 'ÇELİK', 'celik', 'CELIK'].map(searchKey)).size).toBe(1);
  });
});

describe('searchQuerySchema', () => {
  it('bilinmeyen dosya türü reddedilir', () => {
    expect(searchQuerySchema.safeParse({ q: 'x', type: 'exe' }).success).toBe(false);
  });
  it('boş sorgu geçerli (yalnızca filtre ile arama)', () => {
    expect(searchQuerySchema.parse({ type: 'pdf' })).toMatchObject({ q: '', type: 'pdf' });
  });
});
