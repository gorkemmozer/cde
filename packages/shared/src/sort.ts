/** Türkçe alfabeye göre sıralama (Ç, Ğ, İ, Ö, Ş, Ü doğru yerde; sayılar doğal sırada). */
export const trCollator = new Intl.Collator('tr', { sensitivity: 'base', numeric: true });

export function sortByName<T extends { name: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => trCollator.compare(a.name, b.name));
}
