import type { PermissionEntry } from '@cde/shared';
import { describe, expect, it } from 'vitest';
import { inheritedLevel, panelRows, permissionMatrix } from './panel.js';

const chain = [
  { id: 'kok', name: 'Proje Dosyaları' },
  { id: 'statik', name: 'Statik' },
  { id: 'celik', name: 'Çelik' },
];
const e = (
  folderId: string,
  principalType: PermissionEntry['principalType'],
  principalId: string,
  level: PermissionEntry['level'],
): PermissionEntry => ({ folderId, principalType, principalId, level });
const names: Record<string, string> = {
  'member:ali': 'Ali',
  'member:veli': 'Veli',
  'role:mimar': 'Mimar',
  'company:abc': 'ABC İnşaat',
  'all:all': 'Tüm üyeler',
};
const nameOf = (t: string, id: string) => names[`${t}:${id}`];

describe('panelRows', () => {
  it('devralınan ve kendi seviyesi ayrı; etkin seviye en yüksek', () => {
    const rows = panelRows(
      chain,
      [
        e('kok', 'member', 'ali', 'view'),
        e('statik', 'member', 'ali', 'download'),
        e('celik', 'member', 'ali', 'edit'),
      ],
      nameOf,
    );
    expect(rows).toEqual([
      {
        principalType: 'member',
        principalId: 'ali',
        name: 'Ali',
        level: 'edit',
        ownLevel: 'edit',
        inheritedLevel: 'download',
        inheritedFrom: { id: 'statik', name: 'Statik' },
      },
    ]);
  });

  it('yalnızca devralınan; eşit seviyede kaynak en üstteki klasör', () => {
    const [row] = panelRows(
      chain,
      [e('kok', 'role', 'mimar', 'upload'), e('statik', 'role', 'mimar', 'upload')],
      nameOf,
    );
    expect(row).toMatchObject({ level: 'upload', ownLevel: null, inheritedFrom: { id: 'kok' } });
  });

  it('kendi seviyesi devralınandan düşükse etkin seviye devralınandır', () => {
    const [row] = panelRows(
      chain,
      [e('kok', 'member', 'ali', 'edit'), e('celik', 'member', 'ali', 'view')],
      nameOf,
    );
    expect(row).toMatchObject({ level: 'edit', ownLevel: 'view', inheritedLevel: 'edit' });
  });

  it('zincir dışı klasörler ve adı bulunamayan hedefler gösterilmez; sıra: tüm üyeler, şirket, rol, kişi', () => {
    const rows = panelRows(
      chain,
      [
        e('baska', 'member', 'ali', 'manage'),
        e('kok', 'member', 'silinmis', 'view'),
        e('celik', 'member', 'veli', 'view'),
        e('celik', 'member', 'ali', 'view'),
        e('statik', 'role', 'mimar', 'view'),
        e('kok', 'company', 'abc', 'view'),
        e('kok', 'all', 'all', 'view'),
      ],
      nameOf,
    );
    expect(rows.map((r) => r.name)).toEqual(['Tüm üyeler', 'ABC İnşaat', 'Mimar', 'Ali', 'Veli']);
  });
});

describe('inheritedLevel', () => {
  it('yalnızca üst klasörlerdeki aynı hedefin en yüksek seviyesi', () => {
    const entries = [
      e('kok', 'member', 'ali', 'view'),
      e('statik', 'member', 'ali', 'upload'),
      e('celik', 'member', 'ali', 'manage'),
      e('kok', 'member', 'veli', 'manage'),
    ];
    expect(inheritedLevel(['kok', 'statik'], entries, 'member', 'ali')).toBe('upload');
    expect(inheritedLevel(['kok', 'statik'], entries, 'role', 'ali')).toBe('none');
  });
});

describe('permissionMatrix', () => {
  it('klasörler ağaç sırasında (Türkçe), üyeler adına göre, seviyeler kalıtımla', () => {
    const folders = [
      { id: 'kok', parentId: null, name: 'Proje Dosyaları' },
      { id: 'zemin', parentId: 'kok', name: 'Zemin' },
      { id: 'celik', parentId: 'kok', name: 'Çelik' },
      { id: 'detay', parentId: 'celik', name: 'Detay' },
    ];
    const subject = { roleIds: [], companyId: null };
    const r = permissionMatrix(
      folders,
      [e('celik', 'member', 'ali', 'download'), e('detay', 'all', 'all', 'view')],
      [
        { ...subject, userId: 'veli', name: 'Veli', isAdmin: true, company: null },
        { ...subject, userId: 'ali', name: 'Ali', isAdmin: false, company: 'ABC' },
      ],
    );
    expect(r.folders.map((f) => `${f.depth}:${f.name}`)).toEqual([
      '0:Proje Dosyaları',
      '1:Çelik',
      '2:Detay',
      '1:Zemin',
    ]);
    expect(r.members.map((m) => m.name)).toEqual(['Ali', 'Veli']);
    expect(r.levels).toEqual([
      ['none', 'manage'],
      ['download', 'manage'],
      ['download', 'manage'],
      ['none', 'manage'],
    ]);
  });
});
