import { DEFAULT_MARKUP_STYLE, type Markup } from '@cde/shared';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MARKUP_FILTER, filterMarkups } from './MarkupList.js';

const mk = (id: string, author: string, published: boolean, kind: 'rect' | 'cloud'): Markup => ({
  id,
  versionId: '00000000-0000-4000-8000-000000000000',
  page: 1,
  shape: {
    kind,
    points: [
      [0, 0],
      [1, 1],
    ],
  },
  style: DEFAULT_MARKUP_STYLE,
  published,
  issue: null,
  createdBy: { id: author, name: author },
  createdAt: '2026-12-02T10:00:00.000Z',
  updatedAt: '2026-12-02T10:00:00.000Z',
  can: { edit: false, delete: false, publish: false, unpublish: false },
});

const items = [
  mk('a', 'ben', false, 'rect'),
  mk('b', 'ben', true, 'cloud'),
  mk('c', 'o', true, 'rect'),
];
const ids = (f: Partial<typeof DEFAULT_MARKUP_FILTER>) =>
  filterMarkups(items, { ...DEFAULT_MARKUP_FILTER, ...f }, 'ben').map((m) => m.id);

describe('filterMarkups', () => {
  it('varsayılan hepsini gösterir; gizle hiçbirini', () => {
    expect(ids({})).toEqual(['a', 'b', 'c']);
    expect(ids({ hidden: true })).toEqual([]);
  });
  it('yayımlanmış / taslaklarım', () => {
    expect(ids({ show: 'published' })).toEqual(['b', 'c']);
    expect(ids({ show: 'mine' })).toEqual(['a']);
  });
  it('oluşturan ve tür birlikte süzer', () => {
    expect(ids({ author: 'ben', kind: 'rect' })).toEqual(['a']);
    expect(ids({ kind: 'cloud' })).toEqual(['b']);
  });
});
