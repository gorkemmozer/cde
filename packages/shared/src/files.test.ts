import { describe, expect, it } from 'vitest';
import { derivativeKindsFor, fileNameSchema, partCountFor, partSizeFor } from './files.js';

const MiB = 1024 * 1024;

describe('parça boyutu', () => {
  it('küçük dosyada tek parça, 16 MiB', () => {
    expect(partSizeFor(1000)).toBe(16 * MiB);
    expect(partCountFor(1000)).toBe(1);
  });

  it('2 GiB dosya 128 parça', () => {
    expect(partCountFor(2 * 1024 * MiB)).toBe(128);
  });

  it('20 GiB dosyada parça sayısı 10.000 sınırını aşmaz ve her parça ≥ 5 MiB', () => {
    const size = 20 * 1024 * MiB;
    expect(partCountFor(size)).toBeLessThanOrEqual(10_000);
    expect(partSizeFor(size)).toBeGreaterThanOrEqual(5 * MiB);
    expect(partSizeFor(size) * partCountFor(size)).toBeGreaterThanOrEqual(size);
  });
});

describe('dosya adı', () => {
  it('Türkçe ve boşluklu adları kabul eder', () => {
    expect(fileNameSchema.parse(' Zemin Kat Planı (Rev-3).pdf ')).toBe(
      'Zemin Kat Planı (Rev-3).pdf',
    );
  });

  it.each(['a/b.pdf', 'a\\b.pdf', '..', 'x\u0000y', ''])('"%s" reddedilir', (n) => {
    expect(fileNameSchema.safeParse(n).success).toBe(false);
  });
});

describe('derivativeKindsFor', () => {
  it('IFC Fragments üretir; büyük/küçük harf fark etmez', () => {
    expect(derivativeKindsFor('Model.IFC')).toEqual(['fragments']);
  });

  it('PDF tarayıcıda doğrudan açılır; DWG/SKP Faz 2', () => {
    expect(derivativeKindsFor('pafta.pdf')).toEqual([]);
    expect(derivativeKindsFor('plan.dwg')).toEqual([]);
    expect(derivativeKindsFor('README')).toEqual([]);
  });
});
