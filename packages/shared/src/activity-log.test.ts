import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_ACTION_LABELS,
  ACTIVITY_CATEGORIES,
  activityCategoryFilter,
  activityCategory,
  activityDetails,
  activityLabel,
  activityLogQuerySchema,
} from './activity-log.js';

describe('işlem kaydı', () => {
  it('kategori: uzun önek önce (klasör yetkisi yetkidir, klasör değil)', () => {
    expect(activityCategory('folder.permission.set')).toBe('permissions');
    expect(activityCategory('folder.rename')).toBe('folders');
    expect(activityCategory('folder.attributes')).toBe('files');
    expect(activityCategory('version.download')).toBe('downloads');
    expect(activityCategory('version.create')).toBe('files');
    expect(activityCategory('issue.export')).toBe('downloads');
    expect(activityCategory('issue.type.create')).toBe('issues');
    expect(activityCategory('stamp_template.create')).toBe('markups');
    expect(activityCategory('bilinmeyen')).toBe(null);
  });

  it('veritabanı süzgeci kategoriyle birebir: bilinen her eylem tek kategoriye düşer', () => {
    const matches = (action: string, cat: (typeof ACTIVITY_CATEGORIES)[number]) =>
      activityCategoryFilter(cat).some(
        (f) => action.startsWith(f.prefix) && !f.exclude.some((e) => action.startsWith(e)),
      );
    for (const action of [...Object.keys(ACTIVITY_ACTION_LABELS), 'issue.custom_field.create'])
      for (const cat of ACTIVITY_CATEGORIES)
        expect([action, cat, matches(action, cat)]).toEqual([
          action,
          cat,
          activityCategory(action) === cat,
        ]);
  });

  it('bilinen her eylemin kategorisi var; Issue ayarları genel adla', () => {
    for (const a of Object.keys(ACTIVITY_ACTION_LABELS)) expect(activityCategory(a)).not.toBe(null);
    expect(activityLabel('issue.custom_field.create')).toBe('Issue settings changed');
    expect(activityLabel('x.y')).toBe('x.y');
  });

  it('açıklama: ad değişikliği, sürüm, seviye, indirme, kilit', () => {
    expect(activityDetails('document.rename', { from: 'a', to: 'b' })).toBe('"a" → "b"');
    expect(activityDetails('version.restore', { from: 1, number: 3 })).toBe('v1 → v3');
    expect(activityDetails('folder.permission.set', { level: 'download' })).toBe(
      'Level: View + download',
    );
    expect(activityDetails('download.zip', { files: 12 })).toBe('12 files');
    expect(activityDetails('document.unlock', { reason: 'member_removed' })).toBe(
      'Member removed from the project',
    );
    expect(activityDetails('document.rename', null)).toBe(null);
  });

  it('sorgu: virgüllü listeler, tarih biçimi', () => {
    expect(activityLogQuerySchema.parse({ categories: 'files,issues' }).categories).toEqual([
      'files',
      'issues',
    ]);
    expect(activityLogQuerySchema.safeParse({ categories: 'yok' }).success).toBe(false);
    expect(activityLogQuerySchema.safeParse({ from: '04.12.2026' }).success).toBe(false);
    expect(activityLogQuerySchema.parse({}).actors).toEqual([]);
  });
});
