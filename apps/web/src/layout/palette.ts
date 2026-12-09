import { searchKey, sortByName, type Issue, type Rfi, type SearchResult } from '@cde/shared';
import type { IconName } from '../components/Icon.js';

/** Komut paletinde bir satır: simge, ad, sağda kod/numara, gidilecek adres */
export interface PaletteItem {
  id: string;
  icon: IconName;
  label: string;
  meta?: string;
  to: string;
}
export interface PaletteGroup {
  title: string;
  items: PaletteItem[];
}

/** Her gruptan en çok bu kadar satır (palet kısa kalır; tam liste ilgili sayfada) */
export const PALETTE_GROUP_LIMIT = 5;
/** Sunucuya sorulan aramalar için en az karakter */
export const PALETTE_MIN_QUERY = 2;

export interface PaletteInput {
  q: string;
  projectId: string | null;
  projectCode?: string;
  /** Kenar çubuğundaki sayfalar (yetkiye göre süzülmüş) */
  pages: { to: string; label: string; icon: IconName }[];
  projects: { id: string; name: string; code: string }[];
  files?: SearchResult | undefined;
  issues?: readonly Issue[] | undefined;
  rfis?: readonly Rfi[] | undefined;
  members?: readonly { userId: string; name: string | null; username: string }[] | undefined;
}

const matches = (key: string, ...texts: (string | null | undefined)[]) =>
  !key || texts.some((t) => t && searchKey(t).includes(key));

/**
 * Palet grupları (U5): Go to (sayfalar, projeler), Files (klasör ve dosya), Issues, RFIs, People.
 * Arama Türkçe ve aksansız (`searchKey`); dosya ve Issue sonuçları sunucuda yetkiye göre süzülmüş
 * gelir, RFI listesi zaten yalnızca görünenleri içerir. Boş grup gösterilmez.
 */
export function paletteResults(input: PaletteInput): PaletteGroup[] {
  const q = input.q.trim();
  const key = searchKey(q);
  const pid = input.projectId;
  const limit = (items: PaletteItem[]) => items.slice(0, PALETTE_GROUP_LIMIT);
  const remote = q.length >= PALETTE_MIN_QUERY;
  const groups: PaletteGroup[] = [
    {
      title: 'Go to',
      items: limit([
        ...input.pages
          .filter((p) => matches(key, p.label))
          .map((p) => ({
            id: `page:${p.to}`,
            icon: p.icon,
            label: p.label,
            ...(input.projectCode ? { meta: input.projectCode } : {}),
            to: p.to,
          })),
        ...sortByName(input.projects)
          .filter((p) => p.id !== pid && matches(key, p.name, p.code))
          .map((p) => ({
            id: `project:${p.id}`,
            icon: 'apps' as const,
            label: p.name,
            meta: p.code,
            to: `/projects/${p.id}`,
          })),
      ]),
    },
  ];
  if (pid && remote) {
    const files = input.files;
    groups.push({
      title: 'Files',
      items: limit([
        ...(files?.folders ?? []).map((f) => ({
          id: `folder:${f.folder.id}`,
          icon: 'folder' as const,
          label: f.folder.name,
          // The search path ends with the folder itself; show only where it lives.
          meta: f.path
            .filter((p) => p.id !== f.folder.id)
            .map((p) => p.name)
            .join(' / '),
          to: `/projects/${pid}/folders/${f.folder.id}`,
        })),
        ...(files?.documents ?? []).map((d) => ({
          id: `document:${d.document.id}`,
          icon: 'file' as const,
          label: d.document.name,
          meta: `v${d.document.latestVersion.number}`,
          to: `/projects/${pid}/folders/${d.document.folderId}`,
        })),
      ]),
    });
    groups.push({
      title: 'Issues',
      items: limit(
        (input.issues ?? [])
          .filter((i) => matches(key, i.title, String(i.number)))
          .map((i) => ({
            id: `issue:${i.id}`,
            icon: 'issue' as const,
            label: i.title,
            meta: `#${i.number}`,
            to: `/projects/${pid}/issues/${i.id}`,
          })),
      ),
    });
    groups.push({
      title: 'RFIs',
      items: limit(
        (input.rfis ?? [])
          .filter((r) => matches(key, r.title, String(r.number)))
          .map((r) => ({
            id: `rfi:${r.id}`,
            icon: 'rfi' as const,
            label: r.title,
            meta: `#${r.number}`,
            to: `/projects/${pid}/rfis/${r.id}`,
          })),
      ),
    });
  }
  if (pid && q) {
    groups.push({
      title: 'People',
      items: limit(
        (input.members ?? [])
          .filter((m) => matches(key, m.name, m.username))
          .map((m) => ({
            id: `member:${m.userId}`,
            icon: 'members' as const,
            label: m.name ?? m.username,
            meta: m.username,
            to: `/projects/${pid}/members`,
          })),
      ),
    });
  }
  if (pid && q) {
    groups.push({
      title: 'Search',
      items: [
        {
          id: 'search-all',
          icon: 'search',
          label: `Search all files for “${q}”`,
          to: `/projects/${pid}/search?q=${encodeURIComponent(q)}`,
        },
      ],
    });
  }
  return groups.filter((g) => g.items.length > 0);
}
