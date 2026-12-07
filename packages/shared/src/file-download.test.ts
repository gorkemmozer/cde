import { describe, expect, it } from 'vitest';
import {
  appendToFileName,
  createZipDownloadSchema,
  cleanFileName,
  safeFileName,
  uniquePath,
} from './file-download.js';

describe('ZIP adları', () => {
  it('geçersiz karakterler alt çizgi olur; baş/son nokta ve boşluk atılır', () => {
    expect(safeFileName('A/B:C*?.pdf')).toBe('A_B_C__.pdf');
    expect(safeFileName(' .gizli. ')).toBe('gizli');
    // Dışarıdan gelen ad (BCF eki): yol, .., denetim ve çift yönlü karakterler
    expect(cleanFileName('a/b/../../x.png')).toBe('x.png');
    expect(cleanFileName('..')).toBe('_');
    expect(cleanFileName('a\u202egpj.exe')).toBe('agpj.exe');
    expect(cleanFileName('rapor:\u0007.pdf')).toBe('rapor__.pdf');
    expect(cleanFileName('ö'.repeat(300))).toHaveLength(200);
    expect(safeFileName('a\u0001b')).toBe('a_b');
    expect(safeFileName('...')).toBe('_');
    expect(safeFileName('Çizim ğüşİ.pdf')).toBe('Çizim ğüşİ.pdf');
  });

  it('öznitelikler uzantıdan önce ayraçla eklenir; boşlar atlanır', () => {
    expect(appendToFileName('A-101.pdf', ['Mimari', '', 'v3'], '_')).toBe('A-101_Mimari_v3.pdf');
    expect(appendToFileName('README', ['x'], '-')).toBe('README-x');
    expect(appendToFileName('.env', ['x'], '.')).toBe('.env.x');
    expect(appendToFileName('a.pdf', [' '], '_')).toBe('a.pdf');
  });

  it('aynı yol tekrar gelirse numara eklenir (büyük/küçük harf duyarsız)', () => {
    const used = new Set<string>();
    expect(uniquePath(used, 'Paftalar/A.pdf')).toBe('Paftalar/A.pdf');
    expect(uniquePath(used, 'Paftalar/a.PDF')).toBe('Paftalar/a (2).PDF');
    expect(uniquePath(used, 'Paftalar/A.pdf')).toBe('Paftalar/A (3).pdf');
    expect(uniquePath(used, 'A.pdf')).toBe('A.pdf');
    // Türkçe küçük harf: "DİZİN" ile "dizin" aynı dosya
    expect(uniquePath(used, 'DİZİN')).toBe('DİZİN');
    expect(uniquePath(used, 'dizin')).toBe('dizin (2)');
  });

  it('istek: en az bir öğe; en çok 5 öznitelik', () => {
    expect(createZipDownloadSchema.safeParse({}).success).toBe(false);
    const id = '00000000-0000-4000-8000-000000000001';
    expect(createZipDownloadSchema.parse({ folderIds: [id] })).toMatchObject({
      documentIds: [],
      nameAttributes: [],
      delimiter: '_',
    });
    const six = Array.from({ length: 6 }, () => ({ kind: 'system', key: 'version' }));
    expect(
      createZipDownloadSchema.safeParse({ folderIds: [id], nameAttributes: six }).success,
    ).toBe(false);
  });
});
