import { describe, expect, it } from 'vitest';
import {
  createLocationSchema,
  locationPath,
  locationSubtree,
  parseLocationOutline,
  sortLocations,
  type Location,
} from './locations.js';

const L = (id: string, parentId: string | null, name: string, position = 0): Location => ({
  id: `00000000-0000-4000-8000-00000000000${id}`,
  parentId: parentId && `00000000-0000-4000-8000-00000000000${parentId}`,
  name,
  position,
});
const items = [
  L('3', '1', 'Kat 2', 1),
  L('1', null, 'A Blok'),
  L('2', '1', 'Kat 1', 0),
  L('4', '2', 'Oda 101'),
  L('5', null, 'B Blok', 1),
];
const ID = (n: string) => `00000000-0000-4000-8000-00000000000${n}`;

describe('konumlar', () => {
  it('ağaç sırası: kök, altında çocukları sırayla', () => {
    expect(sortLocations(items).map((l) => l.name)).toEqual([
      'A Blok',
      'Kat 1',
      'Oda 101',
      'Kat 2',
      'B Blok',
    ]);
  });

  it('yol ve alt ağaç', () => {
    expect(locationPath(ID('4'), items)).toEqual(['A Blok', 'Kat 1', 'Oda 101']);
    expect([...locationSubtree(ID('1'), items)].sort()).toEqual(
      [ID('1'), ID('2'), ID('3'), ID('4')].sort(),
    );
    expect([...locationSubtree(ID('4'), items)]).toEqual([ID('4')]);
  });

  it('içe aktarma: girinti ve "A > B" yolları; hatalı girinti satırıyla', () => {
    const { paths, errors } = parseLocationOutline(
      'A Blok\n  Kat 1\n    Oda 101\n\tKat 2\nB Blok > Zemin > Lobi\n',
    );
    expect(errors).toEqual([]);
    expect(paths).toEqual([
      ['A Blok'],
      ['A Blok', 'Kat 1'],
      ['A Blok', 'Kat 1', 'Oda 101'],
      ['A Blok', 'Kat 2'],
      ['B Blok', 'Zemin', 'Lobi'],
    ]);
    expect(parseLocationOutline('A\n      B').errors).toEqual([
      'Line 2: indented more than one level',
    ]);
    expect(parseLocationOutline('A >  > C').errors).toEqual(['Line 1: empty name']);
  });

  it('ad: boş ya da ">" içeren reddedilir', () => {
    expect(createLocationSchema.safeParse({ parentId: null, name: ' ' }).success).toBe(false);
    expect(createLocationSchema.safeParse({ parentId: null, name: 'A > B' }).success).toBe(false);
    expect(createLocationSchema.parse({ parentId: null, name: ' Kat 3 ' }).name).toBe('Kat 3');
  });
});
