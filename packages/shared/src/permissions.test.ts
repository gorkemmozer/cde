import { describe, expect, it } from 'vitest';
import { ACTION_MIN_ROLE, can, effectiveFolderRole, type ProjectAction } from './permissions.js';

const actions = Object.keys(ACTION_MIN_ROLE) as ProjectAction[];

describe('can', () => {
  it('üye olmayan hiçbir işlem yapamaz', () => {
    for (const a of actions) {
      expect(can(null, a)).toBe(false);
      expect(can(undefined, a)).toBe(false);
    }
  });

  it('yönetici her işlemi yapabilir', () => {
    for (const a of actions) expect(can('admin', a)).toBe(true);
  });

  it('görüntüleyici yalnızca okuyabilir', () => {
    const allowed = actions.filter((a) => can('viewer', a));
    expect(allowed.every((a) => a.endsWith('.read'))).toBe(true);
    expect(can('viewer', 'document.upload')).toBe(false);
    expect(can('viewer', 'folder.create')).toBe(false);
  });

  it('düzenleyici yükleyip klasör açabilir ama üye yönetemez, silemez', () => {
    expect(can('editor', 'document.upload')).toBe(true);
    expect(can('editor', 'folder.create')).toBe(true);
    expect(can('editor', 'member.manage')).toBe(false);
    expect(can('editor', 'document.delete')).toBe(false);
    expect(can('editor', 'folder.manage')).toBe(false);
  });
});

describe('effectiveFolderRole', () => {
  it('klasör yetkisi yoksa proje rolü geçerlidir', () => {
    expect(effectiveFolderRole('viewer', [])).toBe('viewer');
  });

  it('üst klasörde verilen yetki rolü yükseltir', () => {
    expect(effectiveFolderRole('viewer', ['editor'])).toBe('editor');
    expect(effectiveFolderRole('viewer', ['editor', 'admin'])).toBe('admin');
  });

  it('klasör yetkisi rolü düşürmez', () => {
    expect(effectiveFolderRole('admin', ['viewer'])).toBe('admin');
  });

  it('proje üyesi olmayana klasör yetkisi erişim vermez', () => {
    expect(effectiveFolderRole(null, ['admin'])).toBeNull();
  });
});
