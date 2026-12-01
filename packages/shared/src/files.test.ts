import { describe, expect, it } from 'vitest';
import {
  contentTypeFor,
  derivativeKindsFor,
  fileExtension,
  fileNameSchema,
  isBrowserViewable,
  partCountFor,
  partSizeFor,
} from './files.js';
import { folderNameSchema, folderTreeSchema, treePrefixes } from './projects.js';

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

describe('içerik türü ve görüntülenebilirlik (1.8a)', () => {
  it('uzantı küçük harfe indirilir; uzantısız ve noktayla başlayan ad uzantısızdır', () => {
    expect(fileExtension('Plan.PDF')).toBe('pdf');
    expect(fileExtension('arsiv.tar.gz')).toBe('gz');
    expect(fileExtension('README')).toBe('');
    expect(fileExtension('.env')).toBe('');
  });

  it('tür uzantıdan gelir; tarayıcıda çalışabilecek türler octet-stream olur', () => {
    expect(contentTypeFor('a.pdf')).toBe('application/pdf');
    expect(contentTypeFor('a.PNG')).toBe('image/png');
    for (const n of ['x.html', 'x.htm', 'x.svg', 'x.xml', 'x.js', 'x.xhtml', 'x'])
      expect(contentTypeFor(n), n).toBe('application/octet-stream');
  });

  it('yalnızca PDF tarayıcıda görüntülenir', () => {
    expect(isBrowserViewable('Kat Planı.Pdf')).toBe(true);
    for (const n of ['model.ifc', 'cizim.dwg', 'a.html', 'pdf'])
      expect(isBrowserViewable(n)).toBe(false);
  });
});

describe('klasör adı ve klasör yükleme sınırı (1.8a)', () => {
  it('kontrol karakteri, "." ve ".." reddedilir', () => {
    for (const n of ['a\u0000b', 'a\nb', '.', '..', ' .. '])
      expect(folderNameSchema.safeParse(n).success, JSON.stringify(n)).toBe(false);
    expect(folderNameSchema.safeParse('Statik ..').success).toBe(true);
  });

  it('ön ekler benzersiz ve sığdan derine', () => {
    expect(treePrefixes([['a', 'b'], ['a', 'c'], ['d']])).toEqual([
      ['a'],
      ['d'],
      ['a', 'b'],
      ['a', 'c'],
    ]);
  });

  it('toplam klasör sayısı (ara klasörler dahil) 2000’i aşamaz', () => {
    const deep = (n: number) =>
      Array.from({ length: n }, (_, i) => [`k${i}`, ...Array(29).fill('x')]);
    expect(folderTreeSchema.safeParse({ paths: deep(66) }).success).toBe(true); // 66 × 30 = 1980
    expect(folderTreeSchema.safeParse({ paths: deep(67) }).success).toBe(false); // 2010
  });
});
