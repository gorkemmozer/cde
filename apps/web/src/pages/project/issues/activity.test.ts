import { describe, expect, it } from 'vitest';
import { activityText } from './activity.js';

describe('activityText', () => {
  it('durum ve öncelik Türkçe etiketle', () => {
    expect(activityText('field', { field: 'status', from: 'open', to: 'closed' })).toBe(
      'durumu değiştirdi: Açık → Kapalı',
    );
    expect(activityText('field', { field: 'priority', from: null, to: 'high' })).toBe(
      'önceliği değiştirdi: — → Yüksek',
    );
  });
  it('kimlik içeren alanlarda değer gösterilmez; diğer türler', () => {
    expect(activityText('field', { field: 'assignee', from: 'member:x', to: 'company:y' })).toBe(
      'atananı değiştirdi',
    );
    expect(activityText('attachment', { name: 'foto.png' })).toBe('ek ekledi: foto.png');
    expect(activityText('created', {})).toBe("Issue'yu oluşturdu");
  });
  it('görünmeyen dosyaya yerleşim: ad gösterilmez', () => {
    expect(activityText('field', { field: 'placement', from: null, to: null, hidden: true })).toBe(
      'yerleşimi değiştirdi',
    );
    expect(activityText('field', { field: 'placement', from: null, to: 'A.pdf v1 s.1' })).toBe(
      'yerleşimi değiştirdi: — → A.pdf v1 s.1',
    );
  });
});

describe('özel alan etkinliği', () => {
  it('alan adı ve değerler (liste birleştirilir, sayı Türkçe)', () => {
    expect(
      activityText('field', { field: 'custom', label: 'Blok', from: ['A'], to: ['A', 'B'] }),
    ).toBe('"Blok" alanını değiştirdi: A → A, B');
    expect(activityText('field', { field: 'custom', label: 'Kat', from: 2.5, to: null })).toBe(
      '"Kat" alanını değiştirdi: 2,5 → —',
    );
    expect(activityText('field', { field: 'rootCause', from: null, to: 'Atık' })).toBe(
      'kök nedeni değiştirdi: — → Atık',
    );
  });
});

describe('silme etkinliği', () => {
  it('neden varsa yazılır', () => {
    expect(activityText('deleted', { reason: 'Mükerrer' })).toBe('sildi: Mükerrer');
    expect(activityText('deleted', {})).toBe('sildi');
    expect(activityText('restored', {})).toBe('geri yükledi');
  });
});

describe('BCF etkinliği', () => {
  it('içe aktarma ve güncelleme', () => {
    expect(activityText('bcf_import', {})).toBe('BCF dosyasından içe aktardı');
    expect(activityText('bcf_update', { fields: [] })).toBe('BCF dosyasıyla güncelledi');
  });
});
