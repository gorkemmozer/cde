import { describe, expect, it } from 'vitest';
import type { Subject } from './permissions.js';
import { canAssignTo, canRecord, canViewRecord, type RecordState } from './records.js';
import {
  grantableToolLevels,
  ISSUE_LEVELS,
  toolLevel,
  visibleIssueTypes,
  type IssueLevel,
} from './tools.js';

const ali: Subject = { isAdmin: false, userId: 'ali', roleIds: ['mimar'], companyId: 'abc' };
const e = (
  principalType: 'member' | 'role' | 'company' | 'all',
  principalId: string,
  level: string,
) => ({
  principalType,
  principalId,
  level,
});

describe('toolLevel (ADR 0013)', () => {
  it('varsayılan yetki yok; yönetici her zaman admin', () => {
    expect(toolLevel('issues', [], ali)).toBe('none');
    expect(toolLevel('issues', [], { ...ali, isAdmin: true })).toBe('admin');
  });

  it('kişi, rol, şirket ve tüm üyeler girdilerinin en yükseği; başkasınınki etkilemez', () => {
    const entries = [
      e('all', 'all', 'company'),
      e('company', 'abc', 'companyAssign'),
      e('role', 'mimar', 'full'),
      e('member', 'veli', 'manage'),
      e('company', 'xyz', 'manage'),
    ];
    expect(toolLevel('issues', entries, ali)).toBe('full');
    expect(toolLevel('issues', [e('member', 'ali', 'manage'), ...entries], ali)).toBe('manage');
  });

  it('girdiyle admin verilemez; bilinmeyen seviye yok sayılır', () => {
    expect(
      toolLevel('issues', [e('member', 'ali', 'admin'), e('member', 'ali', 'süper')], ali),
    ).toBe('none');
    expect(grantableToolLevels('issues')).toEqual(['company', 'companyAssign', 'full', 'manage']);
  });
});

const rec = (over: Partial<RecordState> = {}): RecordState => ({
  createdById: 'veli',
  published: true,
  deleted: false,
  participants: [],
  ...over,
});

describe('canViewRecord', () => {
  it('şirket seviyeleri yalnızca oluşturduğunu ve katıldığını görür', () => {
    for (const level of ['company', 'companyAssign'] as IssueLevel[]) {
      expect(canViewRecord(level, rec(), ali)).toBe(false);
      expect(canViewRecord(level, rec({ createdById: 'ali' }), ali)).toBe(true);
      expect(
        canViewRecord(
          level,
          rec({
            participants: [{ kind: 'assignee', principalType: 'company', principalId: 'abc' }],
          }),
          ali,
        ),
      ).toBe(true);
      expect(
        canViewRecord(
          level,
          rec({ participants: [{ kind: 'watcher', principalType: 'role', principalId: 'mimar' }] }),
          ali,
        ),
      ).toBe(true);
      // Şirketteki başka bir kişiye atanmış kayıt görünmez (Forma notu)
      expect(
        canViewRecord(
          level,
          rec({
            participants: [{ kind: 'assignee', principalType: 'member', principalId: 'ayse' }],
          }),
          ali,
        ),
      ).toBe(false);
    }
  });

  it('tüm görünürlük yayımlanmışları görür; taslağı yalnızca yönet ve üstü', () => {
    expect(canViewRecord('full', rec(), ali)).toBe(true);
    expect(canViewRecord('full', rec({ published: false }), ali)).toBe(false);
    expect(canViewRecord('manage', rec({ published: false }), ali)).toBe(true);
  });

  it('atanan/izleyici erişimi olmasa da görür; silineni oluşturan ve yönet ve üstü', () => {
    const watched = rec({
      participants: [{ kind: 'watcher', principalType: 'member', principalId: 'ali' }],
    });
    expect(canViewRecord('none', watched, ali)).toBe(true);
    expect(canViewRecord('none', rec(), ali)).toBe(false);
    expect(canViewRecord('full', rec({ deleted: true, createdById: 'ali' }), ali)).toBe(true);
    expect(canViewRecord('full', rec({ deleted: true }), ali)).toBe(false);
    expect(canViewRecord('manage', rec({ deleted: true }), ali)).toBe(true);
    expect(canViewRecord('manage', rec({ deleted: true, typeVisible: false }), ali)).toBe(false);
  });

  it('tipi görünmeyen kaydı yalnızca oluşturan, atanan ve izleyici görür (2.6b)', () => {
    const hidden = { typeVisible: false } as const;
    expect(canViewRecord('manage', rec(hidden), ali)).toBe(false);
    expect(canViewRecord('full', rec(hidden), ali)).toBe(false);
    expect(canViewRecord('full', rec({ ...hidden, createdById: 'ali' }), ali)).toBe(true);
    expect(
      canViewRecord(
        'company',
        rec({
          ...hidden,
          participants: [{ kind: 'watcher', principalType: 'company', principalId: 'abc' }],
        }),
        ali,
      ),
    ).toBe(true);
  });
});

describe('visibleIssueTypes', () => {
  const entry = (principalId: string, issueTypes: string[] | null) => ({
    principalType: 'member' as const,
    principalId,
    level: 'full',
    issueTypes,
  });
  it('uyan girdilerin birleşimi; biri "tümü" ise ya da yöneticiyse null', () => {
    expect(visibleIssueTypes([entry('ali', ['a']), entry('ali', ['b'])], ali)).toEqual(
      new Set(['a', 'b']),
    );
    expect(visibleIssueTypes([entry('ali', ['a']), entry('ali', null)], ali)).toBeNull();
    expect(visibleIssueTypes([entry('ayse', null), entry('ali', [])], ali)).toEqual(new Set());
    expect(visibleIssueTypes([entry('ali', ['a'])], { ...ali, isAdmin: true })).toBeNull();
    expect(visibleIssueTypes([], ali)).toEqual(new Set());
  });
});

describe('canRecord', () => {
  it('tüm görünürlük yalnızca oluşturduğunu veya atandığını düzenler; yorum herkese açık', () => {
    expect(canRecord('full', rec(), ali, 'comment')).toBe(true);
    expect(canRecord('full', rec(), ali, 'edit')).toBe(false);
    expect(canRecord('full', rec({ createdById: 'ali' }), ali, 'edit')).toBe(true);
    expect(
      canRecord(
        'full',
        rec({ participants: [{ kind: 'assignee', principalType: 'member', principalId: 'ali' }] }),
        ali,
        'edit',
      ),
    ).toBe(true);
    expect(
      canRecord(
        'full',
        rec({ participants: [{ kind: 'watcher', principalType: 'member', principalId: 'ali' }] }),
        ali,
        'edit',
      ),
    ).toBe(false);
  });

  it('silme: yönetenler hepsini, diğerleri kendi oluşturduğunu; geri yükleme yönet ve üstü', () => {
    expect(canRecord('full', rec(), ali, 'delete')).toBe(false);
    expect(canRecord('full', rec({ createdById: 'ali' }), ali, 'delete')).toBe(true);
    expect(canRecord('company', rec({ createdById: 'ali' }), ali, 'delete')).toBe(true);
    expect(canRecord('none', rec({ createdById: 'ali' }), ali, 'delete')).toBe(false);
    expect(canRecord('manage', rec(), ali, 'delete')).toBe(true);
    expect(canRecord('manage', rec({ deleted: true }), ali, 'delete')).toBe(false);
    expect(canRecord('full', rec({ deleted: true, createdById: 'ali' }), ali, 'restore')).toBe(
      false,
    );
    expect(canRecord('manage', rec({ deleted: true, typeVisible: false }), ali, 'restore')).toBe(
      false,
    );
    expect(canRecord('manage', rec({ published: false }), ali, 'publish')).toBe(true);
    expect(canRecord('manage', rec({ deleted: true }), ali, 'restore')).toBe(true);
    expect(canRecord('manage', rec(), ali, 'restore')).toBe(false);
    expect(canRecord('manage', rec(), ali, 'settings')).toBe(false);
    expect(canRecord('admin', rec(), ali, 'settings')).toBe(true);
  });

  it('görmediği kaydı düzenleyemez', () => {
    expect(canRecord('company', rec(), ali, 'edit')).toBe(false);
    expect(canRecord('company', rec({ createdById: 'ali' }), ali, 'edit')).toBe(true);
  });
});

describe('canAssignTo', () => {
  it('kendi şirketi seviyesi yalnızca kendi şirketine ve şirketindeki kişilere atar', () => {
    expect(
      canAssignTo('company', ali, {
        principalType: 'company',
        principalId: 'abc',
        companyId: null,
      }),
    ).toBe(true);
    expect(
      canAssignTo('company', ali, {
        principalType: 'company',
        principalId: 'xyz',
        companyId: null,
      }),
    ).toBe(false);
    expect(
      canAssignTo('company', ali, {
        principalType: 'member',
        principalId: 'ayse',
        companyId: 'abc',
      }),
    ).toBe(true);
    expect(
      canAssignTo('company', ali, {
        principalType: 'member',
        principalId: 'can',
        companyId: 'xyz',
      }),
    ).toBe(false);
    expect(
      canAssignTo('company', ali, { principalType: 'role', principalId: 'mimar', companyId: null }),
    ).toBe(false);
    expect(
      canAssignTo(
        'company',
        { ...ali, companyId: null },
        { principalType: 'member', principalId: 'x', companyId: null },
      ),
    ).toBe(false);
  });

  it('herkese ata ve üstü herkese atar; erişimi olmayan atayamaz', () => {
    for (const level of ['companyAssign', 'full', 'manage', 'admin'] as IssueLevel[])
      expect(
        canAssignTo(level, ali, { principalType: 'role', principalId: 'r', companyId: null }),
      ).toBe(true);
    expect(
      canAssignTo('none', ali, { principalType: 'company', principalId: 'abc', companyId: null }),
    ).toBe(false);
    expect(ISSUE_LEVELS[0]).toBe('none');
  });
});
