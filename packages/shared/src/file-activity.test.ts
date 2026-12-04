import { describe, expect, it } from 'vitest';
import {
  activityPeriod,
  fileActivityDetail,
  fileNotificationText,
  matchFileActivity,
  type FileActivity,
} from './file-activity.js';

const base: FileActivity = {
  id: '1',
  at: '2026-12-01T10:00:00.000Z',
  action: 'version.create',
  actor: { id: '00000000-0000-4000-8000-000000000001', name: 'Ali' },
  versionNumber: 1,
  from: null,
  to: null,
  attributes: [],
};

describe('dosya bildirimi metni', () => {
  const data = {
    projectName: 'P',
    actorId: '00000000-0000-4000-8000-000000000001',
    actorName: 'Ali',
    folderId: '00000000-0000-4000-8000-000000000002',
    folderName: 'Paftalar',
    count: 1,
    files: [
      { documentId: '00000000-0000-4000-8000-000000000003', name: 'A.pdf', versionNumber: 1 },
    ],
  };
  it('tek dosya adıyla, yeni sürüm numarasıyla; birden çoksa sayıyla', () => {
    expect(fileNotificationText(data)).toBe('Ali – Paftalar klasörüne A.pdf eklendi');
    expect(fileNotificationText({ ...data, files: [{ ...data.files[0], versionNumber: 3 }] })).toBe(
      'Ali – Paftalar klasörüne A.pdf (v3) eklendi',
    );
    expect(fileNotificationText({ ...data, count: 12 })).toBe(
      'Ali – Paftalar klasörüne 12 dosya eklendi',
    );
    expect(fileNotificationText({})).toBe('Klasöre dosya eklendi');
  });
});

describe('dosya etkinlikleri', () => {
  it('dönem: 7 gün, 30 gün, 3 ay, daha eski', () => {
    const now = new Date('2026-12-04T12:00:00Z');
    expect(activityPeriod('2026-12-01T00:00:00Z', now)).toBe('week');
    expect(activityPeriod('2026-11-20T00:00:00Z', now)).toBe('month');
    expect(activityPeriod('2026-10-01T00:00:00Z', now)).toBe('quarter');
    expect(activityPeriod('2026-08-01T00:00:00Z', now)).toBe('older');
  });

  it('süzgeç: kişi, eylem, tarih aralığı (uçlar dahil)', () => {
    expect(matchFileActivity(base, {})).toBe(true);
    expect(matchFileActivity(base, { actorIds: ['x'] })).toBe(false);
    expect(matchFileActivity(base, { actorIds: [base.actor.id] })).toBe(true);
    expect(matchFileActivity(base, { actions: ['version.view'] })).toBe(false);
    expect(matchFileActivity(base, { actions: ['version.create'] })).toBe(true);
    const day = new Date(base.at);
    const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    expect(matchFileActivity(base, { from: iso, to: iso })).toBe(true);
    expect(matchFileActivity(base, { from: '2099-01-01' })).toBe(false);
    expect(matchFileActivity(base, { to: '2000-01-01' })).toBe(false);
  });

  it('ayrıntı metni', () => {
    expect(
      fileActivityDetail({ ...base, action: 'document.rename', from: 'a.pdf', to: 'b.pdf' }),
    ).toBe('"a.pdf" → "b.pdf"');
    expect(fileActivityDetail({ ...base, action: 'document.move', from: null, to: 'Arşiv' })).toBe(
      'gizli klasör → "Arşiv"',
    );
    expect(
      fileActivityDetail({
        ...base,
        action: 'document.attributes',
        attributes: ['Disiplin', 'Not'],
      }),
    ).toBe('Disiplin, Not');
    expect(fileActivityDetail({ ...base, action: 'version.restore', from: '1' })).toBe(
      'v1 sürümünden',
    );
    expect(fileActivityDetail(base)).toBe('');
  });
});
