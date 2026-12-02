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
});
