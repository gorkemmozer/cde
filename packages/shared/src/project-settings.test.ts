import { describe, expect, it } from 'vitest';
import {
  datesInOrder,
  isTimeZone,
  sniffImageType,
  timeZoneOptions,
  updateProjectSchema,
  zonedDayStart,
} from './project-settings.js';

const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

describe('proje ayarları', () => {
  it('gün başlangıcı saat diliminde (yaz saati geçişinde de)', () => {
    expect(zonedDayStart('2026-12-04', 'Europe/Istanbul').toISOString()).toBe(
      '2026-12-03T21:00:00.000Z',
    );
    expect(zonedDayStart('2026-12-04', 'UTC').toISOString()).toBe('2026-12-04T00:00:00.000Z');
    // New York: 8 Mart 2026 yaz saatine geçiş (gece yarısı hâlâ EST, -5)
    expect(zonedDayStart('2026-03-08', 'America/New_York').toISOString()).toBe(
      '2026-03-08T05:00:00.000Z',
    );
    expect(zonedDayStart('2026-07-01', 'America/New_York').toISOString()).toBe(
      '2026-07-01T04:00:00.000Z',
    );
  });

  it('saat dilimi doğrulaması ve seçenekler', () => {
    expect(isTimeZone('Europe/Istanbul')).toBe(true);
    expect(isTimeZone('UTC')).toBe(true);
    expect(isTimeZone('Mars/Olympus')).toBe(false);
    expect(isTimeZone('Europe/Istanbul; DROP')).toBe(false);
    expect(timeZoneOptions().slice(0, 2)).toEqual(['Europe/Istanbul', 'UTC']);
  });

  it('görsel türü baytlardan', () => {
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe('image/png');
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    const webp = bytes('RIFF\0\0\0\0WEBPVP8 ');
    expect(sniffImageType(webp)).toBe('image/webp');
    expect(sniffImageType(bytes('<svg onload=x>'))).toBe(null);
  });

  it('güncelleme: varsayılansız, kod büyük harf, tarih sırası', () => {
    expect(updateProjectSchema.parse({ code: 'blg-02' })).toEqual({ code: 'BLG-02' });
    expect(updateProjectSchema.safeParse({}).success).toBe(false);
    expect(updateProjectSchema.safeParse({ timeZone: 'Yok/Yer' }).success).toBe(false);
    expect(updateProjectSchema.safeParse({ startDate: '05.12.2026' }).success).toBe(false);
    expect(datesInOrder('2026-01-01', '2026-12-31')).toBe(true);
    expect(datesInOrder('2026-12-31', '2026-01-01')).toBe(false);
    expect(datesInOrder(null, '2026-01-01')).toBe(true);
  });
});
