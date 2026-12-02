import { describe, expect, it } from 'vitest';
import {
  canCreateMarkup,
  canMarkup,
  createMarkupSchema,
  DEFAULT_MARKUP_STYLE,
  markupAnchor,
  type MarkupAction,
} from './markups.js';
import type { FolderLevel } from './permissions.js';

const allowed = (level: FolderLevel, published: boolean, mine: boolean) =>
  (['view', 'edit', 'delete', 'publish', 'unpublish'] as MarkupAction[]).filter((a) =>
    canMarkup(level, { published, mine }, a),
  );

describe('canMarkup', () => {
  it('yetkisiz ya da seviyesiz kişi hiçbir şey yapamaz', () => {
    expect(allowed('none', true, true)).toEqual([]);
    expect(canMarkup(null, { published: true, mine: false }, 'view')).toBe(false);
    expect(canCreateMarkup('none')).toBe(false);
    expect(canCreateMarkup('view')).toBe(true);
  });

  it('başkasının yayımlanmamış işaretlemesi yönetici dahil kimseye görünmez', () => {
    for (const l of ['view', 'upload', 'edit', 'manage'] as FolderLevel[])
      expect(allowed(l, false, false)).toEqual([]);
  });

  it('view: kendi taslağını düzenler/siler, yayımlayamaz; yayımlanmışları yalnızca görür', () => {
    expect(allowed('view', false, true)).toEqual(['view', 'edit', 'delete']);
    expect(allowed('view', true, false)).toEqual(['view']);
    // Kendi yayımlanmış işaretlemesi (ör. yetkisi sonradan düştü): silebilir, düzenleyemez
    expect(allowed('view', true, true)).toEqual(['view', 'delete']);
    expect(allowed('download', false, true)).toEqual(['view', 'edit', 'delete']);
  });

  it('upload: kendisininkini yayımlar, yayımdan kaldırır, yayımlanmışını düzenler', () => {
    expect(allowed('upload', false, true)).toEqual(['view', 'edit', 'delete', 'publish']);
    expect(allowed('upload', true, true)).toEqual(['view', 'edit', 'delete', 'unpublish']);
    expect(allowed('upload', true, false)).toEqual(['view']);
  });

  it('edit/manage: yayımlanmış herhangi birini düzenler, siler, yayımdan kaldırır', () => {
    for (const l of ['edit', 'manage'] as FolderLevel[]) {
      expect(allowed(l, true, false)).toEqual(['view', 'edit', 'delete', 'unpublish']);
      expect(allowed(l, false, true)).toEqual(['view', 'edit', 'delete', 'publish']);
    }
  });
});

describe('createMarkupSchema', () => {
  const base = { page: 1, style: DEFAULT_MARKUP_STYLE };

  it('türlere göre nokta sayısını denetler', () => {
    const ok = (shape: unknown) => createMarkupSchema.safeParse({ ...base, shape }).success;
    expect(
      ok({
        kind: 'rect',
        points: [
          [0.1, 0.1],
          [0.2, 0.3],
        ],
      }),
    ).toBe(true);
    expect(ok({ kind: 'rect', points: [[0.1, 0.1]] })).toBe(false);
    expect(
      ok({
        kind: 'pen',
        points: [
          [0, 0],
          [0.1, 0.1],
          [0.2, 0.1],
        ],
      }),
    ).toBe(true);
    expect(ok({ kind: 'pen', points: [[0, 0]] })).toBe(false);
    expect(
      ok({
        kind: 'text',
        points: [
          [0, 0],
          [0.1, 0.1],
        ],
        text: 'Not',
      }),
    ).toBe(true);
    expect(
      ok({
        kind: 'text',
        points: [
          [0, 0],
          [0.1, 0.1],
        ],
        text: '  ',
      }),
    ).toBe(false);
    expect(
      ok({
        kind: 'line',
        points: [
          [0, 0],
          [5, 0],
        ],
      }),
    ).toBe(false);
    expect(
      ok({
        kind: 'line',
        points: [
          [0, 0],
          [Number.NaN, 0],
        ],
      }),
    ).toBe(false);
  });

  it('stili denetler', () => {
    const shape = {
      kind: 'line',
      points: [
        [0, 0],
        [1, 1],
      ],
    };
    const ok = (style: unknown) => createMarkupSchema.safeParse({ page: 1, shape, style }).success;
    expect(ok({ ...DEFAULT_MARKUP_STYLE, stroke: 'red' })).toBe(false);
    expect(ok({ ...DEFAULT_MARKUP_STYLE, fill: '#ffd43b' })).toBe(true);
    expect(ok({ ...DEFAULT_MARKUP_STYLE, width: 0 })).toBe(false);
  });
});

describe('markupAnchor', () => {
  it('Issue pini türüne göre işaretlemenin anlamlı noktasına konur', () => {
    const two = (kind: 'rect' | 'cloud' | 'arrow' | 'line') => ({
      kind,
      points: [
        [0.2, 0.6],
        [0.4, 0.3],
      ] as [number, number][],
    });
    expect(markupAnchor(two('cloud'))).toEqual([0.30000000000000004, 0.3]);
    expect(markupAnchor(two('arrow'))).toEqual([0.4, 0.3]);
    expect(markupAnchor(two('line'))[1]).toBeCloseTo(0.45);
    expect(
      markupAnchor({
        kind: 'pen',
        points: [
          [-0.2, 0.5],
          [0.1, 0.1],
        ],
      }),
    ).toEqual([0, 0.5]);
  });
});
