import { describe, expect, it } from 'vitest';
import { holderText, rfiActivityText, transitionLabel } from './labels.js';

describe('RFI etiketleri', () => {
  it('geri gönderme hedefleri ayrı düğme metni alır', () => {
    expect(transitionLabel({ action: 'return', to: 'draft', toHolder: null })).toBe('Send back');
    expect(
      transitionLabel({
        action: 'return',
        target: 'coordinator_review',
        to: 'in_review',
        toHolder: 'coordinator',
      }),
    ).toBe('Send back to coordinator (review)');
  });
  it('durum sahibi yalnızca inceleme ve cevaplandıda', () => {
    expect(holderText({ status: 'in_review', holder: 'reviewers' })).toBe('with reviewers');
    expect(holderText({ status: 'answered', holder: 'coordinator' })).toBe('with coordinator');
    expect(holderText({ status: 'submitted', holder: 'manager' })).toBeNull();
  });
  it('etkinlik metinleri', () => {
    const names = (id: string) => (id === 'u1' ? 'Rıza' : id);
    expect(
      rfiActivityText('rfi_status', { action: 'open', from: 'submitted', to: 'in_review' }, names),
    ).toBe('"Start review" · Submitted → In review');
    expect(rfiActivityText('created', {}, names)).toBe('created the RFI');
    // Görmediği dosyanın adı API'den gelmez
    expect(rfiActivityText('reference', {}, names)).toBe('linked a file');
    expect(rfiActivityText('reference', { name: 'A-101.pdf' }, names)).toBe(
      'linked a file: A-101.pdf',
    );
    expect(rfiActivityText('rfi_skip', { reviewerId: 'u1' }, names)).toBe('skipped reviewer Rıza');
    expect(rfiActivityText('rfi_fields', { fields: ['title', 'dueDate'] }, names)).toBe(
      'edited title, due date',
    );
  });
});
