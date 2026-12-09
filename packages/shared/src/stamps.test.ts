import { describe, expect, it } from 'vitest';
import {
  approverLine,
  canPlaceStamp,
  createStampTemplateSchema,
  DEFAULT_STAMP_ELEMENTS,
  DEFAULT_STAMP_STYLE,
  stampBoxSize,
  stampTextLines,
  type StampContent,
} from './stamps.js';

const content: StampContent = {
  template: 'İnceleme',
  style: DEFAULT_STAMP_STYLE,
  lines: [
    { type: 'company', value: 'Örnek A.Ş.' },
    { type: 'title', value: 'Uygulama Onayı' },
    { type: 'status', value: 'Onaylandı' },
    { type: 'comments', value: '' },
    { type: 'approver', value: 'Ali · 04.12.2026 15:54' },
  ],
};

describe('damga', () => {
  it('onaylayan satırı Türkiye saatiyle (sunucu UTC olsa da)', () => {
    expect(approverLine('Ali Veli', new Date('2026-12-04T12:54:00Z'))).toBe(
      'Ali Veli · 04/12/2026 15:54',
    );
    expect(approverLine('A', new Date('2026-12-31T22:30:00Z'))).toBe('A · 01/01/2027 01:30');
  });

  it('boş satırlar atlanır; başlık ve durum kalın', () => {
    const lines = stampTextLines(content);
    expect(lines.map((l) => l.text)).toEqual([
      'Örnek A.Ş.',
      'Uygulama Onayı',
      'Onaylandı',
      'Ali · 04.12.2026 15:54',
    ]);
    expect(lines.filter((l) => l.bold).map((l) => l.text)).toEqual(['Uygulama Onayı', 'Onaylandı']);
  });

  it('boyut: genişlik 140–320, uzun yorum yüksekliği artırır', () => {
    const small = stampBoxSize(content);
    expect(small.width).toBeGreaterThanOrEqual(140);
    const long = stampBoxSize({
      ...content,
      lines: [...content.lines, { type: 'comments', value: 'x'.repeat(400) }],
    });
    expect(long.width).toBe(320);
    expect(long.height).toBeGreaterThan(small.height * 2);
  });

  it('şablon: başlık zorunlu, öğe tekrar edemez; Yükle seviyesi yerleştirir', () => {
    const ok = { name: 'A', elements: DEFAULT_STAMP_ELEMENTS, style: DEFAULT_STAMP_STYLE };
    expect(createStampTemplateSchema.safeParse(ok).success).toBe(true);
    expect(
      createStampTemplateSchema.safeParse({ ...ok, elements: [{ type: 'company' }] }).success,
    ).toBe(false);
    expect(
      createStampTemplateSchema.safeParse({
        ...ok,
        elements: [...DEFAULT_STAMP_ELEMENTS, { type: 'company' }],
      }).success,
    ).toBe(false);
    expect(canPlaceStamp('view')).toBe(false);
    expect(canPlaceStamp('upload')).toBe(true);
    expect(canPlaceStamp(undefined)).toBe(false);
  });
});
