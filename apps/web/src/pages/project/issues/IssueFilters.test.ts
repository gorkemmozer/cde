import { ISSUE_STATUSES } from '@cde/shared';
import { describe, expect, it } from 'vitest';
import { clearFilters, issueChips, issueCount, removeChip, toggleQuick } from './IssueFilters.js';

const OPEN = ISSUE_STATUSES.filter((s) => s !== 'closed').join(',');
const names = {
  typeIds: new Map([['t1', 'Eksik iş']]),
  assignee: new Map([['none', 'Unassigned']]),
};

describe('issue süzgeç çipleri', () => {
  it('hızlı süzgeçler her zaman, panel süzgeçleri yalnızca ayarlıysa değeriyle', () => {
    const chips = issueChips(
      { assignedToMe: 'true', status: 'open,closed', typeIds: 't1,t9', dueFrom: '2026-12-01' },
      names,
    );
    expect(chips.filter((c) => c.toggle).map((c) => [c.label, c.on])).toEqual([
      ['Assigned to me', true],
      ['Created by me', false],
      ['Overdue', false],
      ['Hide closed', false],
    ]);
    expect(chips.filter((c) => !c.toggle).map((c) => [c.label, c.value])).toEqual([
      ['Status', 'Open, Closed'],
      ['Type', 'Eksik iş, …'],
      ['Due date', '01/12/2026 – …'],
    ]);
  });

  it('"Hide closed" durum süzgecidir; o zaman durum çipi gösterilmez', () => {
    const on = toggleQuick({}, 'hideClosed');
    expect(on).toEqual({ status: OPEN });
    const chips = issueChips(on ?? {}, names);
    expect(chips.find((c) => c.id === 'hideClosed')?.on).toBe(true);
    expect(chips.some((c) => c.id === 'status')).toBe(false);
    expect(toggleQuick(on ?? {}, 'hideClosed')).toEqual({});
  });

  it('aç/kapa çipleri değiştirir; panel süzgeci için null (panel açılır)', () => {
    expect(toggleQuick({}, 'overdue')).toEqual({ overdue: 'true' });
    expect(toggleQuick({ overdue: 'true' }, 'overdue')).toEqual({});
    expect(toggleQuick({}, 'status')).toBeNull();
  });

  it('çip kaldırma iki ucu birden siler; temizleme arama ve sıralamayı korur', () => {
    const f = {
      dueFrom: '2026-12-01',
      dueTo: '2026-12-31',
      q: 'çatı',
      sort: 'title',
      overdue: 'true',
    };
    expect(removeChip(f, 'due')).toEqual({ q: 'çatı', sort: 'title', overdue: 'true' });
    expect(clearFilters(f)).toEqual({ q: 'çatı', sort: 'title' });
  });

  it('öncelik "none", yayım ve özel alan değerleri', () => {
    const chips = issueChips(
      {
        priority: 'none,high',
        published: 'false',
        custom: '{"a":["x"],"b":["y"]}',
        assignee: 'none',
      },
      names,
    );
    const value = (id: string) => chips.find((c) => c.id === id)?.value;
    expect(value('priority')).toBe('None, High');
    expect(value('published')).toBe('Draft');
    expect(value('custom')).toBe('2 set');
    expect(value('assignee')).toBe('Unassigned');
  });

  it('sayı ifadesi tekil/çoğul', () => {
    expect(issueCount(1)).toBe('1 issue');
    expect(issueCount(3, 'deleted')).toBe('3 issues deleted');
  });
});
