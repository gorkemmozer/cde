import type { Issue } from '@cde/shared';
import { describe, expect, it } from 'vitest';
import { changedFields, filledCustom, type IssueFormValues } from './IssueForm.js';

const U = '0193a5b0-0000-7000-8000-0000000000a1';
const issue = {
  title: 'Sızıntı',
  description: null,
  type: { id: U, name: 'Eksik iş', category: 'Kalite' },
  priority: null,
  assignee: { principalType: 'member', principalId: U, name: 'Ali' },
  watchers: [{ principalType: 'member', principalId: U, name: 'Ali' }],
  startDate: null,
  dueDate: '2026-12-10',
  location: { id: U, path: ['A Blok'], ids: [U] },
  locationDetail: null,
  rootCause: null,
  custom: { [U]: 'A', b: ['X'] },
} as unknown as Issue;
const values = (over: Partial<IssueFormValues> = {}): IssueFormValues => ({
  title: 'Sızıntı',
  description: '',
  typeId: U,
  status: 'open',
  priority: null,
  assignee: { principalType: 'member', principalId: U },
  watchers: [{ principalType: 'member', principalId: U }],
  startDate: null,
  dueDate: '2026-12-10',
  locationId: U,
  locationDetail: '',
  rootCauseId: null,
  custom: { [U]: 'A', b: ['X'] },
  ...over,
});

describe('changedFields', () => {
  it('konum değişince ya da kaldırılınca locationId', () => {
    expect(changedFields(issue, values({ locationId: null }))).toEqual({ locationId: null });
    const L = '0193a5b0-0000-7000-8000-0000000000b2';
    expect(changedFields(issue, values({ locationId: L }))).toEqual({ locationId: L });
  });
  it('değişiklik yoksa boş; boş metin null ile aynı sayılır', () => {
    expect(changedFields(issue, values())).toEqual({});
  });
  it('yalnızca değişen alanlar; boşaltılan açıklama null, kaldırılan atanan null', () => {
    expect(
      changedFields(
        issue,
        values({ title: ' Yeni ', priority: 'high', dueDate: null, assignee: null }),
      ),
    ).toEqual({
      title: 'Yeni',
      priority: 'high',
      dueDate: null,
      assignee: null,
    });
  });
  it('kök neden ve yalnızca değişen özel alanlar; boşaltılan özel alan null', () => {
    expect(
      changedFields(issue, values({ rootCauseId: U, custom: { [U]: 'A', b: null, c: 3 } })),
    ).toEqual({ rootCauseId: U, custom: { b: null, c: 3 } });
  });
});

describe('filledCustom', () => {
  it('boş değerleri atar', () => {
    expect(filledCustom({ a: null, b: [], c: 0, d: 'x' })).toEqual({ c: 0, d: 'x' });
  });
});
