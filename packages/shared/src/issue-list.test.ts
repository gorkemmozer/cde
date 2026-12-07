import { describe, expect, it } from 'vitest';
import {
  issueExportSchema,
  issueListQuerySchema,
  matchIssue,
  neutralizeFormula,
  savedQuerySchema,
  sortIssues,
} from './issue-list.js';
import type { Issue } from './issues.js';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const F = '00000000-0000-4000-8000-00000000000f';
const issue = (over: Partial<Issue>): Issue =>
  ({
    number: 1,
    title: 'Sızıntı',
    status: 'open',
    priority: null,
    type: { id: A, name: 'Eksik iş', category: 'Kalite' },
    rootCause: null,
    custom: {},
    assignee: null,
    createdBy: { id: A, name: 'Ali' },
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    publishedAt: '2026-12-01T10:00:00.000Z',
    startDate: null,
    dueDate: null,
    ...over,
  }) as Issue;
const q = (raw: Record<string, string>) => issueListQuerySchema.parse(raw);
const ctx = { userId: A, today: '2026-12-03' };
const m = (i: Issue, raw: Record<string, string>) => matchIssue(i, q(raw), ctx);

describe('matchIssue', () => {
  it('atanan: kişi/rol/şirket anahtarı ve atanmamış', () => {
    const assigned = issue({
      assignee: { principalType: 'role', principalId: B, name: 'Mimar' },
    });
    expect(m(assigned, { assignee: `role:${B}` })).toBe(true);
    expect(m(assigned, { assignee: `member:${B}` })).toBe(false);
    expect(m(issue({}), { assignee: 'none' })).toBe(true);
    expect(issueListQuerySchema.safeParse({ assignee: 'kisi:1' }).success).toBe(false);
  });

  it('öncelik (yok dahil), tarih aralığı, yayım ve oluşturan', () => {
    expect(m(issue({}), { priority: 'none' })).toBe(true);
    expect(m(issue({ priority: 'high' }), { priority: 'low,high' })).toBe(true);
    expect(
      m(issue({ dueDate: '2026-12-10' }), { dueFrom: '2026-12-01', dueTo: '2026-12-10' }),
    ).toBe(true);
    expect(m(issue({ dueDate: null }), { dueTo: '2026-12-10' })).toBe(false);
    expect(m(issue({ publishedAt: null }), { published: 'true' })).toBe(false);
    expect(m(issue({}), { createdByMe: 'true' })).toBe(true);
    expect(m(issue({ createdBy: { id: B, name: 'X' } }), { createdBy: A })).toBe(false);
    expect(m(issue({}), { createdTo: '2026-11-30' })).toBe(false);
  });

  it('özel alan: liste ve çoklu liste değerleri kesişirse', () => {
    const custom = JSON.stringify({ [F]: ['B Blok'] });
    expect(m(issue({ custom: { [F]: 'B Blok' } }), { custom })).toBe(true);
    expect(m(issue({ custom: { [F]: ['A Blok', 'B Blok'] } }), { custom })).toBe(true);
    expect(m(issue({ custom: {} }), { custom })).toBe(false);
    expect(issueListQuerySchema.safeParse({ custom: '{bozuk' }).success).toBe(false);
  });

  it('arama başlık (Türkçe aksansız) ya da numara; termini geçmiş kapalıyı saymaz', () => {
    expect(m(issue({}), { q: 'sizinti' })).toBe(true);
    expect(m(issue({ number: 12 }), { q: '#12' })).toBe(true);
    expect(m(issue({ dueDate: '2026-12-01' }), { overdue: 'true' })).toBe(true);
    expect(m(issue({ dueDate: '2026-12-01', status: 'closed' }), { overdue: 'true' })).toBe(false);
  });
});

describe('sortIssues', () => {
  const items = [
    issue({ number: 1, title: 'Çatı', dueDate: '2026-12-05', priority: 'low' }),
    issue({ number: 2, title: 'Zemin', dueDate: null, priority: 'critical' }),
    issue({ number: 3, title: 'Cephe', dueDate: '2026-12-01', priority: null }),
  ];
  const nums = (f: Parameters<typeof sortIssues>[1], d: 'asc' | 'desc') =>
    sortIssues(items, f, d).map((i) => i.number);
  it('Türkçe ad sırası, tarih ve öncelik; boşlar sonda', () => {
    expect(nums('title', 'asc')).toEqual([3, 1, 2]);
    expect(nums('dueDate', 'asc')).toEqual([3, 1, 2]);
    expect(nums('dueDate', 'desc')).toEqual([1, 3, 2]);
    expect(nums('priority', 'desc')).toEqual([2, 1, 3]);
    expect(nums('number', 'desc')).toEqual([3, 2, 1]);
  });
});

describe('kayıtlı süzgeç ve dışa aktarma şemaları', () => {
  it('bilinmeyen anahtar ve geçersiz değer reddedilir', () => {
    expect(savedQuerySchema.safeParse({ status: 'open', q: 'çatı' }).success).toBe(true);
    expect(savedQuerySchema.safeParse({ bilinmez: '1' }).success).toBe(false);
    expect(savedQuerySchema.safeParse({ status: 'yok' }).success).toBe(false);
  });
  it('ayrıntılı rapor yalnızca PDF', () => {
    expect(issueExportSchema.safeParse({ format: 'xlsx', layout: 'detail' }).success).toBe(false);
    expect(issueExportSchema.parse({ format: 'pdf' }).options).toEqual({
      cover: true,
      customFields: true,
      comments: true,
      photos: true,
    });
  });
  it('formül etkisizleştirme', () => {
    expect(neutralizeFormula('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`);
    expect(neutralizeFormula('Statik')).toBe('Statik');
    // Baştaki boşluk ve tam genişlikli işaretler (2.12 not B-3)
    expect(neutralizeFormula(' =1+1')).toBe(`' =1+1`);
    expect(neutralizeFormula('\u00a0@SUM(A1)')).toBe(`'\u00a0@SUM(A1)`);
    expect(neutralizeFormula('＝1+1')).toBe(`'＝1+1`);
    expect(neutralizeFormula('A = B')).toBe('A = B');
  });
});
