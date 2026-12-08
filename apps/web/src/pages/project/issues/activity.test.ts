import { describe, expect, it } from 'vitest';
import { activityText } from './activity.js';

describe('activityText', () => {
  it('durum ve öncelik etiketle', () => {
    expect(activityText('field', { field: 'status', from: 'open', to: 'closed' })).toBe(
      'changed the status: Open → Closed',
    );
    expect(activityText('field', { field: 'priority', from: null, to: 'high' })).toBe(
      'changed the priority: — → High',
    );
  });
  it('kimlik içeren alanlarda değer gösterilmez; diğer türler', () => {
    expect(activityText('field', { field: 'assignee', from: 'member:x', to: 'company:y' })).toBe(
      'changed the assignee',
    );
    expect(activityText('attachment', { name: 'foto.png' })).toBe('added an attachment: foto.png');
    expect(activityText('created', {})).toBe('created the issue');
  });
  it('görünmeyen dosyaya yerleşim: ad gösterilmez', () => {
    expect(activityText('field', { field: 'placement', from: null, to: null, hidden: true })).toBe(
      'changed the placement',
    );
    expect(activityText('field', { field: 'placement', from: null, to: 'A.pdf v1 s.1' })).toBe(
      'changed the placement: — → A.pdf v1 s.1',
    );
  });
});

describe('özel alan etkinliği', () => {
  it('alan adı ve değerler (liste birleştirilir, sayı İngiliz biçimi)', () => {
    expect(
      activityText('field', { field: 'custom', label: 'Blok', from: ['A'], to: ['A', 'B'] }),
    ).toBe('changed "Blok": A → A, B');
    expect(activityText('field', { field: 'custom', label: 'Kat', from: 2.5, to: null })).toBe(
      'changed "Kat": 2.5 → —',
    );
    expect(activityText('field', { field: 'rootCause', from: null, to: 'Atık' })).toBe(
      'changed the root cause: — → Atık',
    );
  });
});

describe('silme etkinliği', () => {
  it('neden varsa yazılır', () => {
    expect(activityText('deleted', { reason: 'Mükerrer' })).toBe('deleted the issue: Mükerrer');
    expect(activityText('deleted', {})).toBe('deleted the issue');
    expect(activityText('restored', {})).toBe('restored the issue');
  });
});

describe('BCF etkinliği', () => {
  it('içe aktarma ve güncelleme', () => {
    expect(activityText('bcf_import', {})).toBe('imported the issue from a BCF file');
    expect(activityText('bcf_update', { fields: [] })).toBe('updated the issue from a BCF file');
  });
});
