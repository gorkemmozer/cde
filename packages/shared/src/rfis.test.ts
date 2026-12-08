import { describe, expect, it } from 'vitest';
import type { Subject } from './permissions.js';
import {
  EMPTY_RFI_TYPE_FIELDS,
  missingRfiFields,
  rfiTypeFieldsSchema,
  updateRfiTypeSchema,
  ballInCourt,
  canAttachRfi,
  canEditRfi,
  canRespondRfi,
  canViewRfi,
  DEFAULT_RFI_SETTINGS,
  RFI_TRANSITIONS,
  rfiTransitions,
  type RfiState,
} from './rfis.js';

const U = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const CREATOR = U(1);
const MANAGER = U(2);
const COORD = U(3);
const REV1 = U(4);
const REV2 = U(5);
const OPT = U(6);
const OTHER = U(7);
const subj = (userId: string, extra: Partial<Subject> = {}): Subject => ({
  userId,
  isAdmin: false,
  companyId: null,
  roleIds: [],
  ...extra,
});
const base = (over: Partial<RfiState> = {}): RfiState => ({
  status: 'draft',
  holder: null,
  workflow: 'default',
  createdById: CREATOR,
  managerId: MANAGER,
  coordinatorId: null,
  reviewers: [REV1, REV2],
  optionalReviewers: [OPT],
  responded: [],
  skipped: [],
  watchers: [],
  reopenTo: null,
  deleted: false,
  ...over,
});
const actions = (
  s: RfiState,
  who: string,
  level: Parameters<typeof rfiTransitions>[2] = 'creator',
) =>
  rfiTransitions(s, subj(who), level).map(
    (t) => `${t.action}${t.target ? `:${t.target}` : ''}→${t.to}/${t.toHolder ?? '-'}`,
  );

describe('RFI varsayılan iş akışı (Forma tablosu)', () => {
  it('taslak: oluşturan ve yönetici gönderir; yönetici geçersiz sayabilir', () => {
    expect(actions(base(), CREATOR)).toEqual(['submit→submitted/manager']);
    expect(actions(base(), MANAGER, 'manager')).toEqual([
      'submit→submitted/manager',
      'void→void/-',
    ]);
    expect(actions(base(), OTHER, 'reviewer')).toEqual([]);
  });

  it('gönderim bekliyor: yönetici açar, geri gönderir, erken kapatır', () => {
    const s = base({ status: 'submitted', holder: 'manager' });
    expect(actions(s, MANAGER, 'manager')).toEqual([
      'open→in_review/reviewers',
      'return→draft/-',
      'close→closed/-',
      'void→void/-',
    ]);
    expect(actions(s, CREATOR)).toEqual([]);
  });

  it('incelemede: yalnızca yanıt bekleyen zorunlu inceleyen geri gönderir; yanıtlama düğme değildir', () => {
    const s = base({ status: 'in_review', holder: 'reviewers', responded: [REV1] });
    expect(actions(s, REV2, 'reviewer')).toEqual(['return→submitted/manager']);
    expect(actions(s, REV1, 'reviewer')).toEqual([]);
    expect(actions(s, OPT, 'reviewer')).toEqual([]);
  });

  it('cevaplandı: yönetici kapatır ya da incelemeye geri gönderir', () => {
    const s = base({ status: 'answered', holder: 'manager' });
    expect(actions(s, MANAGER, 'manager')).toEqual([
      'close→closed/-',
      'return→in_review/reviewers',
      'void→void/-',
    ]);
  });

  it('kapalı: ayar açıksa yönetici kapanış öncesi duruma yeniden açar; kapalıysa hiçbir eylem yok', () => {
    const s = base({ status: 'closed', reopenTo: { status: 'answered', holder: 'manager' } });
    expect(actions(s, MANAGER, 'manager')).toEqual([]);
    expect(
      rfiTransitions(s, subj(MANAGER), 'manager', {
        ...DEFAULT_RFI_SETTINGS,
        reopenClosed: true,
      }).map((t) => `${t.action}→${t.to}`),
    ).toEqual(['reopen→answered']);
  });

  it('atanmamış ama yönetici seviyesindeki kişi de yönetici eylemlerini yapar', () => {
    const s = base({ status: 'submitted', holder: 'manager' });
    expect(actions(s, OTHER, 'manager')[0]).toBe('open→in_review/reviewers');
    expect(actions(s, OTHER, 'coordinator')).toEqual([]);
  });

  it('silinmiş ya da erişimsiz kişide eylem yok', () => {
    expect(actions(base({ deleted: true }), CREATOR)).toEqual([]);
    expect(actions(base(), CREATOR, 'none')).toEqual([]);
  });
});

describe('RFI koordinatörlü iş akışı', () => {
  const c = (over: Partial<RfiState>) =>
    base({ workflow: 'coordinator', coordinatorId: COORD, ...over });
  it('yönetici koordinatöre açar', () => {
    expect(actions(c({ status: 'submitted', holder: 'manager' }), MANAGER, 'manager')[0]).toBe(
      'open→in_review/coordinator',
    );
  });
  it('koordinatör yönlendirir, doğrudan yanıtlar ya da geri gönderir', () => {
    expect(
      actions(c({ status: 'in_review', holder: 'coordinator' }), COORD, 'coordinator'),
    ).toEqual([
      'forward→in_review/reviewers',
      'answer→answered/manager',
      'return→submitted/manager',
    ]);
  });
  it('inceleyenlerin yanıtı koordinatöre; koordinatör yöneticiye yanıtlar ya da inceleyenlere döndürür', () => {
    expect(
      RFI_TRANSITIONS.coordinator.find((t) => t.by === 'reviewer' && t.action === 'answer')
        ?.toHolder,
    ).toBe('coordinator');
    expect(actions(c({ status: 'answered', holder: 'coordinator' }), COORD, 'coordinator')).toEqual(
      ['answer→answered/manager', 'return→in_review/reviewers'],
    );
  });
  it('top yöneticideyken koordinatörün eylemi yok (tutucuya göre)', () => {
    expect(actions(c({ status: 'answered', holder: 'manager' }), COORD, 'coordinator')).toEqual([]);
  });
  it('yönetici cevaplananı koordinatörün yanıtına ya da incelemesine geri gönderir', () => {
    expect(actions(c({ status: 'answered', holder: 'manager' }), MANAGER, 'manager')).toEqual([
      'close→closed/-',
      'return:coordinator_answer→answered/coordinator',
      'return:coordinator_review→in_review/coordinator',
      'void→void/-',
    ]);
  });
});

describe('ball in court', () => {
  it('duruma göre', () => {
    const ids = (s: RfiState) => ballInCourt(s).map((p) => p.principalId);
    expect(ids(base())).toEqual([CREATOR]);
    expect(ids(base({ status: 'submitted', holder: 'manager' }))).toEqual([MANAGER]);
    expect(ids(base({ status: 'in_review', holder: 'reviewers', responded: [REV1] }))).toEqual([
      REV2,
    ]);
    expect(ids(base({ status: 'in_review', holder: 'reviewers', skipped: [REV2] }))).toEqual([
      REV1,
    ]);
    expect(
      ids(
        base({
          workflow: 'coordinator',
          coordinatorId: COORD,
          status: 'in_review',
          holder: 'coordinator',
        }),
      ),
    ).toEqual([COORD]);
    expect(ids(base({ status: 'answered', holder: 'manager' }))).toEqual([MANAGER]);
    expect(ids(base({ status: 'closed' }))).toEqual([CREATOR]);
    expect(ids(base({ status: 'void' }))).toEqual([]);
  });
});

describe('RFI görünürlüğü ve yetkiler', () => {
  it('taslak yalnızca oluşturan ve yöneticilere', () => {
    expect(canViewRfi(base(), subj(CREATOR), 'creator')).toBe(true);
    expect(canViewRfi(base(), subj(OTHER), 'reviewer')).toBe(false);
    expect(canViewRfi(base(), subj(OTHER), 'manager')).toBe(true);
    expect(canViewRfi(base(), subj(REV1), 'reviewer')).toBe(false); // taslakta inceleyen de görmez
  });
  it('açık RFI: ilgililer ve (ayar açıkken) inceleyen+; kapalı: (ayar açıkken) erişimi olan herkes', () => {
    const open = base({ status: 'in_review', holder: 'reviewers' });
    expect(canViewRfi(open, subj(REV1), 'reviewer')).toBe(true);
    expect(canViewRfi(open, subj(OTHER), 'reviewer')).toBe(true);
    expect(canViewRfi(open, subj(OTHER), 'creator')).toBe(false);
    expect(
      canViewRfi(open, subj(OTHER), 'reviewer', {
        ...DEFAULT_RFI_SETTINGS,
        openVisibleToReviewers: false,
      }),
    ).toBe(false);
    const closed = base({ status: 'closed' });
    expect(canViewRfi(closed, subj(OTHER), 'creator')).toBe(true);
    expect(canViewRfi(closed, subj(OTHER), 'none')).toBe(false);
    expect(
      canViewRfi(closed, subj(OTHER), 'creator', {
        ...DEFAULT_RFI_SETTINGS,
        closedVisibleToAll: false,
      }),
    ).toBe(false);
  });
  it('izleyici rol/şirket üzerinden de ilgilidir', () => {
    const s = base({
      status: 'submitted',
      holder: 'manager',
      watchers: [{ principalType: 'company', principalId: U(50) }],
    });
    expect(canViewRfi(s, subj(OTHER, { companyId: U(50) }), 'none')).toBe(true);
  });
  it('yanıt: zorunlu inceleyen top kendisindeyken (ve yanıtını düzenlerken); isteğe bağlı açıkken', () => {
    const s = base({ status: 'in_review', holder: 'reviewers', responded: [REV1] });
    expect(canRespondRfi(s, subj(REV1))).toBe(true);
    expect(canRespondRfi(s, subj(REV2))).toBe(true);
    expect(canRespondRfi(s, subj(OPT))).toBe(true);
    expect(canRespondRfi(base({ status: 'answered', holder: 'manager' }), subj(REV1))).toBe(false);
    expect(canRespondRfi(base({ status: 'answered', holder: 'manager' }), subj(OPT))).toBe(true);
    expect(canRespondRfi(base({ status: 'closed' }), subj(OPT))).toBe(false);
  });
  it('düzenleme: taslakta oluşturan, açıkken yönetici; kapalıda kimse', () => {
    expect(canEditRfi(base(), subj(CREATOR), 'creator')).toBe(true);
    expect(
      canEditRfi(base({ status: 'submitted', holder: 'manager' }), subj(CREATOR), 'creator'),
    ).toBe(false);
    expect(
      canEditRfi(base({ status: 'submitted', holder: 'manager' }), subj(MANAGER), 'manager'),
    ).toBe(true);
    expect(canEditRfi(base({ status: 'closed' }), subj(MANAGER), 'manager')).toBe(false);
  });
  it('ek: düzenleyebilen, yanıt yazabilen ya da top kendisindeki koordinatör; kapalıda kimse', () => {
    expect(canAttachRfi(base(), subj(CREATOR), 'creator')).toBe(true);
    const sub = base({ status: 'submitted', holder: 'manager' });
    expect(canAttachRfi(sub, subj(CREATOR), 'creator')).toBe(false);
    expect(canAttachRfi(sub, subj(MANAGER), 'manager')).toBe(true);
    const rev = base({ status: 'in_review', holder: 'reviewers' });
    expect(canAttachRfi(rev, subj(REV1), 'reviewer')).toBe(true);
    expect(canAttachRfi(rev, subj(OTHER), 'reviewer')).toBe(false);
    const c = base({ workflow: 'coordinator', coordinatorId: COORD, status: 'in_review' });
    expect(canAttachRfi({ ...c, holder: 'coordinator' }, subj(COORD), 'coordinator')).toBe(true);
    expect(canAttachRfi({ ...c, holder: 'reviewers' }, subj(COORD), 'coordinator')).toBe(false);
    expect(canAttachRfi(base({ status: 'closed' }), subj(MANAGER), 'manager')).toBe(false);
    expect(canAttachRfi(base({ deleted: true }), subj(CREATOR), 'creator')).toBe(false);
  });
});

describe('RFI tipi düzenleme şeması', () => {
  it('verilmeyen alanlar varsayılanla dolmaz', () => {
    expect(updateRfiTypeSchema.parse({ name: 'Yeni ad' })).toEqual({ name: 'Yeni ad' });
  });
});

describe('RFI zorunlu alanları (3.1e)', () => {
  const F = '00000000-0000-4000-8000-000000000099';
  const values = {
    suggestedAnswer: null,
    reviewers: [],
    watchers: [],
    dueDate: '2026-12-20',
    location: null,
    locationDetail: '  ',
    priority: 'high',
    costImpact: null,
    scheduleImpact: null,
    discipline: null,
    category: null,
    externalId: null,
    custom: { [F]: [] },
  };
  it('boş standart ve özel alanlar ad olarak döner', () => {
    expect(
      missingRfiFields(
        { required: ['dueDate', 'reviewers', 'locationDetail', F], custom: [F] },
        values,
        [{ id: F, name: 'Paket' }],
      ),
    ).toEqual(['İnceleyenler', 'Konum ayrıntısı', 'Paket']);
    expect(missingRfiFields(EMPTY_RFI_TYPE_FIELDS, values, [])).toEqual([]);
  });
  it('tipte olmayan özel alan zorunlu yapılamaz', () => {
    expect(rfiTypeFieldsSchema.safeParse({ required: [F], custom: [] }).success).toBe(false);
    expect(rfiTypeFieldsSchema.safeParse({ required: ['bilinmeyen'], custom: [] }).success).toBe(
      false,
    );
    expect(rfiTypeFieldsSchema.safeParse({ required: [F, 'priority'], custom: [F] }).success).toBe(
      true,
    );
  });
});
