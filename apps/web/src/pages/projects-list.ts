import { searchKey, sortByName, type Project } from '@cde/shared';
import { formatDay as day } from '../labels.js';

export type ProjectsView = 'all' | 'admin';

/**
 * Ana sayfa proje listesi: görünüm (tümü / yönettiklerim) ve ad ya da koda göre aksansız süzme,
 * Türkçe ad sırasıyla.
 */
export function filterProjects(projects: Project[], view: ProjectsView, q: string): Project[] {
  const key = searchKey(q.trim());
  return sortByName(
    projects.filter(
      (p) =>
        (view === 'all' || p.isAdmin) &&
        (!key || searchKey(p.name).includes(key) || searchKey(p.code).includes(key)),
    ),
  );
}

/** "08/12/2026 – 30/06/2028", yalnızca biri varsa "From …" / "Until …" */
export function projectDates(p: Pick<Project, 'startDate' | 'endDate'>): string | null {
  if (p.startDate && p.endDate) return `${day(p.startDate)} – ${day(p.endDate)}`;
  if (p.startDate) return `From ${day(p.startDate)}`;
  if (p.endDate) return `Until ${day(p.endDate)}`;
  return null;
}
