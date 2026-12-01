import { describe, expect, it } from 'vitest';
import { decideDocumentAction, type DocumentAction } from './document-actions.js';
import type { FolderLevel } from './permissions.js';

const mine = { createdById: 'ali', lockedById: null };
const theirs = { createdById: 'veli', lockedById: null };
const d = (
  level: FolderLevel,
  doc: typeof mine | typeof theirs | { createdById: string; lockedById: string | null },
  action: DocumentAction,
) => decideDocumentAction(level, doc, 'ali', action);

describe('decideDocumentAction (ADR 0011)', () => {
  it('Oluştur + Yükle: kendi dosyasını adlandırır/siler, başkasınınkini değil; taşıyamaz', () => {
    expect(d('upload', mine, 'rename')).toBe('ok');
    expect(d('upload', mine, 'delete')).toBe('ok');
    expect(d('upload', theirs, 'rename')).toBe('forbidden');
    expect(d('upload', theirs, 'delete')).toBe('forbidden');
    expect(d('upload', mine, 'move')).toBe('forbidden');
    expect(d('upload', theirs, 'newVersion')).toBe('ok');
  });

  it('Düzenle: herkesin dosyasında adlandır, taşı, sil, kilitle, sürümü güncel yap', () => {
    for (const a of ['rename', 'delete', 'restore', 'move', 'lock', 'makeCurrent'] as const)
      expect(d('edit', theirs, a), a).toBe('ok');
  });

  it('İndir ve altı hiçbir değişiklik yapamaz', () => {
    for (const a of ['rename', 'delete', 'move', 'lock', 'makeCurrent', 'newVersion'] as const)
      expect(d('download', mine, a), a).toBe('forbidden');
  });

  it('başkasının kilidi değişiklikleri engeller (locked), kendi kilidi engellemez', () => {
    const lockedByVeli = { createdById: 'ali', lockedById: 'veli' };
    for (const a of ['rename', 'delete', 'move', 'makeCurrent', 'newVersion'] as const)
      expect(d('edit', lockedByVeli, a), a).toBe('locked');
    expect(d('edit', lockedByVeli, 'lock')).toBe('locked');
    const lockedByMe = { createdById: 'veli', lockedById: 'ali' };
    expect(d('edit', lockedByMe, 'rename')).toBe('ok');
    expect(d('upload', lockedByMe, 'newVersion')).toBe('ok');
    // Kendi kilidini yeniden kilitlemek idempotent
    expect(d('edit', lockedByMe, 'lock')).toBe('ok');
  });

  it('yetkisiz kişi kilidi öğrenmez: önce yetki', () => {
    expect(d('download', { createdById: 'ali', lockedById: 'veli' }, 'rename')).toBe('forbidden');
  });

  it('kilidi kilitleyen veya Yönet açar; Düzenle başkasının kilidini açamaz; kilitsiz dosya açılamaz', () => {
    expect(d('view', { createdById: 'x', lockedById: 'ali' }, 'unlock')).toBe('ok');
    expect(d('edit', { createdById: 'x', lockedById: 'veli' }, 'unlock')).toBe('forbidden');
    expect(d('manage', { createdById: 'x', lockedById: 'veli' }, 'unlock')).toBe('ok');
    // Kilitsiz dosya: Yönet için 409 (not_locked), yetkisiz için yine 403
    expect(d('manage', theirs, 'unlock')).toBe('not_locked');
    expect(d('edit', theirs, 'unlock')).toBe('forbidden');
  });
});
