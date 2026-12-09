import type { Rfi, RfiType } from '@cde/shared';
import { describe, expect, it } from 'vitest';
import { filterRfis, RFI_OPEN_FILTER, rfiChips } from './RfisPage.js';
import { changedRfiFields, toRfiInput, valuesForType, valuesFromRfi } from './RfiForm.js';

const U = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const person = (n: number, name = `K${n}`) => ({
  principalType: 'member' as const,
  principalId: U(n),
  name,
});

const rfi = (over: Partial<Rfi> = {}): Rfi => ({
  id: U(90),
  projectId: U(91),
  number: 7,
  title: 'Kolon donatısı',
  status: 'in_review',
  holder: 'reviewers',
  type: { id: U(80), name: 'Genel', workflow: 'default' },
  question: 'Etriye aralığı?',
  suggestedAnswer: null,
  officialResponse: null,
  officialResponseAt: null,
  manager: person(2),
  coordinator: null,
  reviewers: [
    { ...person(3), responded: false, skipped: false },
    { ...person(4), responded: true, skipped: false },
  ],
  optionalReviewers: [],
  watchers: [{ principalType: 'role', principalId: U(50), name: 'Mimar' }],
  ballInCourt: [person(3, 'Rıza')],
  dueDate: '2026-12-20',
  location: null,
  locationDetail: null,
  costImpact: null,
  scheduleImpact: null,
  priority: 'normal',
  discipline: null,
  category: null,
  externalId: null,
  custom: {},
  createdBy: { id: U(1), name: 'Ali' },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  submittedAt: null,
  closedAt: null,
  can: {
    edit: true,
    respond: false,
    attach: true,
    manage: true,
    comment: true,
    skipReviewers: true,
    transitions: [],
  },
  ...over,
});

describe('RFI formu', () => {
  it('değişmeyen form boş fark verir; sıra farkı değişiklik sayılmaz', () => {
    const r = rfi();
    const v = valuesFromRfi(r);
    expect(changedRfiFields(r, v)).toEqual({});
    expect(changedRfiFields(r, { ...v, reviewers: [U(4), U(3)] })).toEqual({});
    // Özel alanlar: yalnızca değişen anahtar; silinen null
    const c = rfi({ custom: { [U(70)]: 'A', [U(71)]: 3 } });
    expect(
      changedRfiFields(c, { ...valuesFromRfi(c), custom: { [U(71)]: 3, [U(72)]: ['x'] } }),
    ).toEqual({ custom: { [U(70)]: null, [U(72)]: ['x'] } });
    const two = rfi({
      watchers: [
        { principalType: 'role', principalId: U(50), name: 'Mimar' },
        { principalType: 'company', principalId: U(51), name: 'Yapı A.Ş.' },
      ],
    });
    const w = valuesFromRfi(two);
    expect(changedRfiFields(two, { ...w, watchers: [...w.watchers].reverse() })).toEqual({});
  });

  it('yalnızca değişen alanlar; boş metin null, tip değişimi ayrı', () => {
    const r = rfi({ discipline: 'Statik' });
    const v = valuesFromRfi(r);
    expect(
      changedRfiFields(r, {
        ...v,
        title: ' Yeni başlık ',
        discipline: '  ',
        reviewers: [U(3)],
        typeId: U(81),
      }),
    ).toEqual({ title: 'Yeni başlık', discipline: null, reviewers: [U(3)], typeId: U(81) });
  });

  it('tip seçilince varsayılan kişiler ve termin dolar; yazılan metin korunur', () => {
    const type: RfiType = {
      id: U(81),
      name: 'Cephe',
      workflow: 'coordinator',
      active: true,
      isDefault: false,
      defaults: {
        managerId: U(2),
        coordinatorId: U(5),
        reviewers: [U(3)],
        optionalReviewers: [],
        watchers: [],
        dueDays: 0,
      },
      fields: { required: [], custom: [] },
    };
    const prev = { ...valuesForType(null), title: 'Panel', question: 'Derz?' };
    const v = valuesForType(type, prev);
    expect(v).toMatchObject({
      typeId: U(81),
      title: 'Panel',
      managerId: U(2),
      coordinatorId: U(5),
      reviewers: [U(3)],
      dueDate: new Date().toISOString().slice(0, 10),
    });
    // Varsayılan akışta koordinatör gönderilmez
    expect(valuesForType({ ...type, workflow: 'default' }).coordinatorId).toBeNull();
    expect(toRfiInput(v).suggestedAnswer).toBeNull();
  });
});

describe('RFI listesi süzgeci', () => {
  const items = [
    rfi(),
    rfi({ id: U(92), number: 8, title: 'Çatı şapı', status: 'closed', ballInCourt: [person(1)] }),
  ];
  it('arama Türkçe karakterden bağımsız, numara tam eşleşir', () => {
    const f = (q: string) => filterRfis(items, { q, statuses: [], mine: false }, null);
    expect(f('cati').map((r) => r.number)).toEqual([8]);
    expect(f('7').map((r) => r.number)).toEqual([7]);
  });
  it('durum ve "top bende"', () => {
    expect(
      filterRfis(items, { q: '', statuses: ['closed'], mine: false }, null).map((r) => r.number),
    ).toEqual([8]);
    expect(
      filterRfis(items, { q: '', statuses: [], mine: true }, U(3)).map((r) => r.number),
    ).toEqual([7]);
  });
});

describe('RFI tipi gövdesi', () => {
  it('koordinatör yalnızca koordinatörlü akışta gönderilir; ad kırpılır', async () => {
    const { typeBody } = await import('./RfiSettings.js');
    const v = {
      name: ' Cephe ',
      workflow: 'default' as const,
      active: true,
      isDefault: false,
      managerId: U(2),
      coordinatorId: U(5),
      reviewers: [],
      optionalReviewers: [],
      watchers: [],
      dueDays: 7,
      required: ['dueDate', U(70), U(71)],
      custom: [U(70)],
    };
    expect(typeBody(v)).toMatchObject({
      name: 'Cephe',
      defaults: { managerId: U(2), coordinatorId: null, dueDays: 7 },
    });
    expect(typeBody({ ...v, workflow: 'coordinator' }).defaults.coordinatorId).toBe(U(5));
    // Tipten çıkarılan özel alan zorunlu listesinden düşer
    expect(typeBody(v).fields).toEqual({ required: ['dueDate', U(70)], custom: [U(70)] });
  });
});

describe('RFI süzgeç çipleri', () => {
  it('"Hide closed" kapalı ve geçersiz dışındaki durumlardır; o zaman durum çipi yok', () => {
    expect(RFI_OPEN_FILTER).toEqual(['draft', 'submitted', 'in_review', 'answered']);
    const hidden = rfiChips([...RFI_OPEN_FILTER].reverse(), false);
    expect(hidden.find((c) => c.id === 'hideClosed')?.on).toBe(true);
    expect(hidden.some((c) => c.id === 'status')).toBe(false);
  });
  it('durum süzgeci değeriyle, "top bende" aç/kapa', () => {
    const chips = rfiChips(['answered', 'closed'], true);
    expect(chips.map((c) => [c.label, c.value ?? c.on])).toEqual([
      ['Ball in court: me', true],
      ['Hide closed', false],
      ['Status', 'Answered, Closed'],
    ]);
    expect(rfiChips([], false).some((c) => c.value ?? c.on)).toBe(false);
  });
});
