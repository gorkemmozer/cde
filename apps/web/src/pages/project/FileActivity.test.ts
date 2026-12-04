import { describe, expect, it } from 'vitest';
import { activityCsv, activityFileName } from './FileActivity.js';

describe('dosya etkinliği CSV', () => {
  it('kullanıcı adları ve dosya adı formül olarak çalışmaz; süzgeç başlıkta', () => {
    const csv = activityCsv({
      projectName: 'P',
      fileName: '=cmd.pdf',
      actors: ['@Ali'],
      actions: ['version.view'],
      from: '2026-12-01',
      to: '',
      items: [
        {
          id: '1',
          at: '2026-12-01T10:00:00.000Z',
          action: 'document.rename',
          actor: { id: '00000000-0000-4000-8000-000000000001', name: '+Ali' },
          versionNumber: null,
          from: '-a.pdf',
          to: 'b.pdf',
          attributes: [],
        },
      ],
    });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain(`"Dosya";"'=cmd.pdf"`);
    expect(csv).toContain(`"Kullanıcı";"'@Ali"`);
    expect(csv).toContain('"Etkinlik";"Görüntülendi"');
    expect(csv).toContain('"Dönem";"2026-12-01 – …"');
    expect(csv).toContain(`"Yeniden adlandırıldı";"'+Ali";"";"""-a.pdf"" → ""b.pdf"""`);
  });

  it('dosya adı: proje, tarih ve saat; dosya sisteminde geçersiz karakterler değişir', () => {
    expect(activityFileName('A/B: P', new Date(2026, 0, 13, 11, 56, 6))).toBe(
      'A_B_ P_dosya etkinliği_20260113_11.56.06.csv',
    );
  });
});
