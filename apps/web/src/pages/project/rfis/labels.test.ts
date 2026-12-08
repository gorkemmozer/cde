import { describe, expect, it } from 'vitest';
import { holderText, rfiActivityText, transitionLabel } from './labels.js';

describe('RFI etiketleri', () => {
  it('geri gönderme hedefleri ayrı düğme metni alır', () => {
    expect(transitionLabel({ action: 'return', to: 'draft', toHolder: null })).toBe('Geri gönder');
    expect(
      transitionLabel({
        action: 'return',
        target: 'coordinator_review',
        to: 'in_review',
        toHolder: 'coordinator',
      }),
    ).toBe('Koordinatöre geri gönder (inceleme)');
  });
  it('durum sahibi yalnızca inceleme ve cevaplandıda', () => {
    expect(holderText({ status: 'in_review', holder: 'reviewers' })).toBe('inceleyenlerde');
    expect(holderText({ status: 'answered', holder: 'coordinator' })).toBe('koordinatörde');
    expect(holderText({ status: 'submitted', holder: 'manager' })).toBeNull();
  });
  it('etkinlik metinleri', () => {
    const names = (id: string) => (id === 'u1' ? 'Rıza' : id);
    expect(
      rfiActivityText('rfi_status', { action: 'open', from: 'submitted', to: 'in_review' }, names),
    ).toBe('"İncelemeye aç" · Gönderim bekliyor → İncelemede');
    expect(rfiActivityText('created', {}, names)).toBe('oluşturdu');
    // Görmediği dosyanın adı API'den gelmez
    expect(rfiActivityText('reference', {}, names)).toBe('bir dosya bağladı');
    expect(rfiActivityText('reference', { name: 'A-101.pdf' }, names)).toBe(
      'dosya bağladı: A-101.pdf',
    );
    expect(rfiActivityText('rfi_skip', { reviewerId: 'u1' }, names)).toBe(
      'Rıza adlı inceleyeni atladı',
    );
    expect(rfiActivityText('rfi_fields', { fields: ['title', 'dueDate'] }, names)).toBe(
      'düzenledi: başlık, termin',
    );
  });
});
