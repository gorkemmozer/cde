import { describe, expect, it } from 'vitest';
import {
  canFolder,
  canProject,
  FOLDER_ACTION_MIN_LEVEL,
  FOLDER_LEVELS,
  folderLevels,
  type FolderAction,
  type PermissionEntry,
  type Subject,
} from './permissions.js';

// Ağaç: kök → statik → celik ; kök → mimari
const folders = [
  { id: 'kok', parentId: null },
  { id: 'statik', parentId: 'kok' },
  { id: 'celik', parentId: 'statik' },
  { id: 'mimari', parentId: 'kok' },
];
const ali: Subject = { isAdmin: false, userId: 'ali', roleIds: ['muhendis'], companyId: 'abc' };
const e = (
  folderId: string,
  principalType: PermissionEntry['principalType'],
  principalId: string,
  level: PermissionEntry['level'],
): PermissionEntry => ({
  folderId,
  principalType,
  principalId,
  level,
});
const levels = (entries: PermissionEntry[], s: Subject = ali) =>
  Object.fromEntries(folderLevels(folders, entries, s));

describe('folderLevels', () => {
  it('varsayılan: yetki yoksa hiçbir klasör görünmez (ADR 0010 kararı)', () => {
    expect(levels([])).toEqual({ kok: 'none', statik: 'none', celik: 'none', mimari: 'none' });
  });

  it('yönetici her klasörde Yönet', () => {
    expect(new Set(Object.values(levels([], { ...ali, isAdmin: true })))).toEqual(
      new Set(['manage']),
    );
  });

  it('yetki alt klasörlere iner', () => {
    expect(levels([e('statik', 'member', 'ali', 'download')])).toEqual({
      kok: 'none',
      statik: 'download',
      celik: 'download',
      mimari: 'none',
    });
  });

  it('alt klasörde yükseltilir, düşürülemez', () => {
    const r = levels([
      e('kok', 'all', 'all', 'download'),
      e('celik', 'member', 'ali', 'edit'),
      e('statik', 'member', 'ali', 'view'),
    ]);
    expect(r).toEqual({ kok: 'download', statik: 'download', celik: 'edit', mimari: 'download' });
  });

  it('kişi, rol, şirket ve tüm üyeler girdilerinin en yükseği', () => {
    const entries = [
      e('mimari', 'all', 'all', 'view'),
      e('mimari', 'company', 'abc', 'download'),
      e('mimari', 'role', 'muhendis', 'upload'),
      e('mimari', 'member', 'ali', 'view'),
    ];
    expect(levels(entries).mimari).toBe('upload');
  });

  it('başkasının, başka rolün ve başka şirketin girdileri etkilemez', () => {
    const entries = [
      e('kok', 'member', 'veli', 'manage'),
      e('kok', 'role', 'mimar', 'manage'),
      e('kok', 'company', 'xyz', 'manage'),
    ];
    expect(levels(entries).kok).toBe('none');
  });

  it('şirketi olmayan kişiye şirket girdisi uygulanmaz', () => {
    expect(levels([e('kok', 'company', 'abc', 'edit')], { ...ali, companyId: null }).kok).toBe(
      'none',
    );
  });
});

describe('canFolder', () => {
  const actions = Object.keys(FOLDER_ACTION_MIN_LEVEL) as FolderAction[];
  it('Erişim yok hiçbir işlem yapamaz; Yönet hepsini yapar', () => {
    for (const a of actions) {
      expect(canFolder('none', a)).toBe(false);
      expect(canFolder('manage', a)).toBe(true);
    }
  });

  it('seviye matrisi (ADR 0010 tablosu)', () => {
    expect(canFolder('view', 'document.read')).toBe(true);
    expect(canFolder('view', 'document.download')).toBe(false);
    expect(canFolder('download', 'document.download')).toBe(true);
    expect(canFolder('download', 'document.upload')).toBe(false);
    expect(canFolder('upload', 'folder.create')).toBe(true);
    expect(canFolder('upload', 'document.edit')).toBe(false);
    expect(canFolder('edit', 'document.edit')).toBe(true);
    expect(canFolder('edit', 'folder.manage')).toBe(false);
  });

  it('seviyeler sıralı ve her işlem tek seviyeye bağlı', () => {
    expect(FOLDER_LEVELS).toEqual(['none', 'view', 'download', 'upload', 'edit', 'manage']);
  });
});

describe('canProject', () => {
  it('üye okur; yönetmek yöneticiye özgü; üye olmayan hiçbir şey', () => {
    expect(canProject({ isAdmin: false }, 'member.read')).toBe(true);
    expect(canProject({ isAdmin: false }, 'member.manage')).toBe(false);
    expect(canProject({ isAdmin: true }, 'project.manage')).toBe(true);
    expect(canProject(null, 'project.read')).toBe(false);
  });
});
