import type { Project } from '@cde/shared';
import { Modal } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { useId, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { usePaletteSearch, useProjects } from '../api/hooks.js';
import { Icon } from '../components/Icon.js';
import { paletteResults, PALETTE_MIN_QUERY } from './palette.js';
import type { NavItem } from './Sidebar.js';

/**
 * "Search or jump to" (Ctrl K, U5): tek kutuda sayfalar, projeler, dosya ve klasörler, Issue, RFI
 * ve kişiler. Oklar seçer, Enter açar, Escape kapatır. Görünmeyen kayıt sonuçta yer almaz (sunucu
 * süzer).
 */
export function CommandPalette({
  opened,
  onClose,
  project,
  nav,
}: {
  opened: boolean;
  onClose: () => void;
  project: Project | null;
  nav: { main: NavItem[]; project: NavItem[]; footer: NavItem[] } | null;
}) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [debounced] = useDebouncedValue(q, 200);
  const navigate = useNavigate();
  const projects = useProjects();
  const pid = project?.id ?? null;
  const pages = nav ? [...nav.main, ...nav.project, ...nav.footer] : [];
  const tools = {
    issues: pages.some((p) => p.icon === 'issue'),
    rfis: pages.some((p) => p.icon === 'rfi'),
  };
  const search = usePaletteSearch(opened ? pid : null, debounced, tools);
  const groups = paletteResults({
    q,
    projectId: pid,
    ...(project ? { projectCode: project.code } : {}),
    pages: pages.map((p) => ({ to: p.to, label: p.label, icon: p.icon })),
    projects: projects.data ?? [],
    files: search.files.data,
    issues: search.issues.data?.items,
    rfis: search.rfis.data?.items,
    members: search.members.data,
  });
  const flat = groups.flatMap((g) => g.items);
  const current = Math.min(active, Math.max(flat.length - 1, 0));
  const loading =
    q.trim().length >= PALETTE_MIN_QUERY &&
    (q !== debounced || search.files.isFetching || search.issues.isFetching);
  const listId = useId();
  const optionId = (i: number) => `${listId}-${i}`;

  const close = () => {
    setQ('');
    setActive(0);
    onClose();
  };
  const go = (to: string) => {
    close();
    void navigate(to);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!flat.length) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((current + step + flat.length) % flat.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = flat[current];
      if (item) go(item.to);
    }
  };

  // Grubun ilk satırının düz listedeki sırası (oklar düz liste üzerinde gezinir)
  const starts = groups.map((_, gi) => groups.slice(0, gi).reduce((n, g) => n + g.items.length, 0));
  return (
    <Modal.Root opened={opened} onClose={close} size={560} yOffset="12vh">
      <Modal.Overlay />
      <Modal.Content aria-label="Search or jump to" className="apc-cmd" radius="lg">
        <div className="apc-cmd-input">
          <Icon name="search" size={18} />
          <input
            data-autofocus
            role="combobox"
            aria-label="Search or jump to"
            aria-expanded={flat.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={flat.length ? optionId(current) : undefined}
            placeholder={
              project
                ? `Search ${project.code}: files, issues, RFIs, people`
                : 'Jump to a project or page'
            }
            value={q}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setQ(value);
              setActive(0);
            }}
            onKeyDown={onKey}
          />
          {loading && <span className="apc-spinner" aria-label="Searching" />}
        </div>
        <div className="apc-cmd-list" id={listId} role="listbox" aria-label="Results">
          {groups.map((g, gi) => (
            <div key={g.title} role="group" aria-label={g.title}>
              <div className="apc-cmd-group" aria-hidden>
                {g.title}
              </div>
              {g.items.map((item, ii) => {
                const i = (starts[gi] ?? 0) + ii;
                return (
                  <div
                    key={item.id}
                    id={optionId(i)}
                    role="option"
                    aria-selected={i === current}
                    className={`apc-cmd-item${i === current ? ' is-active' : ''}`}
                    onMouseEnter={() => setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => go(item.to)}
                  >
                    <Icon name={item.icon} size={18} />
                    <span className="apc-cmd-label">{item.label}</span>
                    {item.meta && <span className="apc-cmd-meta">{item.meta}</span>}
                  </div>
                );
              })}
            </div>
          ))}
          {flat.length === 0 && (
            <div className="apc-cmd-empty">
              {loading ? 'Searching…' : q.trim() ? 'Nothing found.' : 'Type to search.'}
            </div>
          )}
        </div>
        <div className="apc-cmd-foot" aria-hidden>
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> move
          </span>
          <span>
            <kbd>Enter</kbd> open
          </span>
          <span>
            <kbd>Esc</kbd> close
          </span>
        </div>
      </Modal.Content>
    </Modal.Root>
  );
}
