import { describe, expect, it } from 'vitest';
import { sortByName } from './sort.js';

describe('sortByName', () => {
  it('Türkçe harfleri alfabedeki yerine koyar', () => {
    const names = [
      'Paftalar',
      'Çelik',
      'Betonarme',
      'İnşaat',
      'Ozon',
      'Ölçü',
      'Şantiye',
      'Sıva',
      'Ulaşım',
      'Üst Yapı',
      'Isı',
    ];
    expect(sortByName(names.map((name) => ({ name }))).map((x) => x.name)).toEqual([
      'Betonarme',
      'Çelik',
      'Isı',
      'İnşaat',
      'Ozon',
      'Ölçü',
      'Paftalar',
      'Sıva',
      'Şantiye',
      'Ulaşım',
      'Üst Yapı',
    ]);
  });

  it('sayıları doğal sırayla dizer (Kat 2 < Kat 10)', () => {
    expect(sortByName([{ name: 'Kat 10' }, { name: 'Kat 2' }]).map((x) => x.name)).toEqual([
      'Kat 2',
      'Kat 10',
    ]);
  });
});
