import { FOLDER_LEVEL_LABELS, neutralizeFormula, type PermissionReport } from '@cde/shared';

const BOM = String.fromCharCode(0xfeff);

/**
 * CSV hücresi: `neutralizeFormula` (`@cde/shared`, XLSX raporuyla ortak) formül olarak çalışacak
 * değerin başına `'` ekler. Klasör ve kişi adlarını kullanıcılar verir.
 */
export { neutralizeFormula };
const csvCell = (v: string) => `"${v.replaceAll('"', '""')}"`;

/** Excel'in Türkçe karakterleri doğru açması için BOM + noktalı virgül */
export function toCsv(r: PermissionReport): string {
  const head = ['Klasör', ...r.members.map((m) => neutralizeFormula(m.name))];
  const lines = r.folders.map((f, i) => [
    `${'  '.repeat(f.depth)}${neutralizeFormula(f.name)}`,
    ...(r.levels[i] ?? []).map((l) => FOLDER_LEVEL_LABELS[l]),
  ]);
  return csvTable([head, ...lines]);
}

/** Hücreleri tırnaklayıp BOM'lu, noktalı virgüllü CSV'ye çevirir (formül nötrleme çağıranda) */
export const csvTable = (rows: readonly (readonly string[])[]) =>
  `${BOM}${rows.map((row) => row.map(csvCell).join(';')).join('\r\n')}`;
