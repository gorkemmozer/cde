import { FOLDER_LEVEL_LABELS, type PermissionReport } from '@cde/shared';

const BOM = String.fromCharCode(0xfeff);

/**
 * CSV hücresi. `= + - @` (ve sekme/satır başı) ile başlayan değer Excel'de formül olarak çalışır
 * (CSV enjeksiyonu): başına `'` eklenir. Klasör ve kişi adlarını kullanıcılar verir.
 */
export const neutralizeFormula = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const csvCell = (v: string) => `"${v.replaceAll('"', '""')}"`;

/** Excel'in Türkçe karakterleri doğru açması için BOM + noktalı virgül */
export function toCsv(r: PermissionReport): string {
  const head = ['Klasör', ...r.members.map((m) => neutralizeFormula(m.name))];
  const lines = r.folders.map((f, i) => [
    `${'  '.repeat(f.depth)}${neutralizeFormula(f.name)}`,
    ...(r.levels[i] ?? []).map((l) => FOLDER_LEVEL_LABELS[l]),
  ]);
  return `${BOM}${[head, ...lines].map((row) => row.map(csvCell).join(';')).join('\r\n')}`;
}
