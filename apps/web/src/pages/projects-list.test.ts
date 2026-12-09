import type { Project } from '@cde/shared';
import { describe, expect, it } from 'vitest';
import { filterProjects, projectDates } from './projects-list.js';

const p = (name: string, code: string, isAdmin = false) =>
  ({ id: code, name, code, isAdmin, startDate: null, endDate: null }) as unknown as Project;

describe('ana sayfa proje listesi', () => {
  const list = [
    p('Zeytinlik Villaları', 'ZYT-01'),
    p('Çeşme Otel', 'CSM-02', true),
    p('İzmir Ofis', 'IZM'),
  ];

  it('Türkçe ad sırası; yönettiklerim görünümü yalnızca yöneticisi olunanları gösterir', () => {
    expect(filterProjects(list, 'all', '').map((x) => x.code)).toEqual(['CSM-02', 'IZM', 'ZYT-01']);
    expect(filterProjects(list, 'admin', '').map((x) => x.code)).toEqual(['CSM-02']);
  });

  it('ad ya da kodla aksansız ve büyük/küçük harf duyarsız süzer', () => {
    expect(filterProjects(list, 'all', 'cesme').map((x) => x.code)).toEqual(['CSM-02']);
    expect(filterProjects(list, 'all', 'İZMİR').map((x) => x.code)).toEqual(['IZM']);
    expect(filterProjects(list, 'all', 'zyt').map((x) => x.code)).toEqual(['ZYT-01']);
    expect(filterProjects(list, 'admin', 'zyt')).toEqual([]);
    expect(filterProjects(list, 'all', '  ')).toHaveLength(3);
  });

  it('tarih aralığı gün/ay/yıl; yalnızca biri varsa From/Until', () => {
    expect(projectDates({ startDate: '2026-12-08', endDate: '2028-06-30' })).toBe(
      '08/12/2026 – 30/06/2028',
    );
    expect(projectDates({ startDate: '2026-12-08', endDate: null })).toBe('From 08/12/2026');
    expect(projectDates({ startDate: null, endDate: '2028-06-30' })).toBe('Until 30/06/2028');
    expect(projectDates({ startDate: null, endDate: null })).toBeNull();
  });
});
