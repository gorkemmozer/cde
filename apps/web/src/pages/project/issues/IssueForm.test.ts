import type { Issue } from '@cde/shared';
import { describe, expect, it } from 'vitest';
import { changedFields, type IssueFormValues } from './IssueForm.js';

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
  locationDetail: null,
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
  locationDetail: '',
  ...over,
});

describe('changedFields', () => {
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
});
