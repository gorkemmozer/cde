import { describe, expect, it } from 'vitest';
import { neutralizeFormula, toCsv } from './report-csv.js';

describe('yetki raporu CSV', () => {
  it('formülle başlayan adları etkisizleştirir (CSV enjeksiyonu)', () => {
    for (const v of ['=HYPERLINK("x")', '+1', '-2', '@SUM(A1)', '\tx'])
      expect(neutralizeFormula(v)).toBe(`'${v}`);
    expect(neutralizeFormula('Statik')).toBe('Statik');
  });

  it('klasör ve kişi adları CSV içinde etkisiz; tırnaklar kaçışlı', () => {
    const csv = toCsv({
      folders: [
        { id: '0193a5b0-0000-7000-8000-000000000001', name: 'Kök', depth: 0 },
        { id: '0193a5b0-0000-7000-8000-000000000002', name: '=cmd|"/c calc"!A1', depth: 1 },
      ],
      members: [
        {
          userId: '0193a5b0-0000-7000-8000-000000000003',
          name: '@ali',
          isAdmin: false,
          company: null,
        },
      ],
      levels: [['view'], ['edit']],
    });
    const rows = csv.slice(1).split('\r\n');
    expect(rows[0]).toBe('"Klasör";"\'@ali"');
    expect(rows[2]).toBe('"  \'=cmd|""/c calc""!A1";"Düzenle"');
  });
});
