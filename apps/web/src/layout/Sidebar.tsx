import { canProject, searchKey, sortByName, type Project } from '@cde/shared';
import {
  Menu,
  Modal,
  Skeleton,
  Stack,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
  VisuallyHidden,
} from '@mantine/core';
import { useHotkeys } from '@mantine/hooks';
import { useState, type ReactNode } from 'react';
import { useAuth } from 'react-oidc-context';
import { NavLink, useMatch, useNavigate } from 'react-router';
import { useMe, useMyToolLevels, useProject, useProjects } from '../api/hooks.js';
import { Icon, type IconName } from '../components/Icon.js';
import { NotificationBell } from '../components/NotificationBell.js';

const COLLAPSED_KEY = 'apc.sidebar.collapsed';
const readCollapsed = () => {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
};

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  /** Alt adreslerde de etkin (dosya klasörleri dizinin altında değil) */
  end?: boolean;
}

/** Projedeki modüller; yetkiye bağlı olanlar yalnızca görebilene (API yine denetler) */
export function projectNav(
  project: Project,
  tools: { issues: string; rfis: string } | undefined,
): { main: NavItem[]; project: NavItem[]; footer: NavItem[] } {
  const base = `/projects/${project.id}`;
  return {
    main: [
      { to: base, label: 'Files', icon: 'folder', end: true },
      ...(tools && tools.issues !== 'none'
        ? [{ to: `${base}/issues`, label: 'Issues', icon: 'issue' as const }]
        : []),
      ...(tools && tools.rfis !== 'none'
        ? [{ to: `${base}/rfis`, label: 'RFIs', icon: 'rfi' as const }]
        : []),
    ],
    project: [
      { to: `${base}/members`, label: 'People', icon: 'members' },
      ...(canProject(project, 'member.manage')
        ? [{ to: `${base}/permissions`, label: 'Permission report', icon: 'lock' as const }]
        : []),
      ...(canProject(project, 'project.manage')
        ? [{ to: `${base}/activity`, label: 'Activity log', icon: 'activity' as const }]
        : []),
    ],
    footer: canProject(project, 'member.manage')
      ? [{ to: `${base}/settings`, label: 'Project settings', icon: 'settings' }]
      : [],
  };
}

/** Proje karosundaki kısa kod: kodun ilk parçası (BGK-24 → BGK) */
export const projectInitials = (code: string) =>
  (code.split(/[-_\s]/)[0] ?? code).slice(0, 3).toLocaleUpperCase('tr');

/**
 * APC'nin tek gezinme sütunu (Tasarım Sistemi 2): Wordmark, proje kartı, "Search or jump to"
 * (Ctrl K), modüller, kullanıcı. 248 px; simgelere daralır (tercih tarayıcıda saklanır).
 * Görüntüleyicide kendiliğinden dar.
 */
export function Sidebar({ forceCollapsed = false }: { forceCollapsed?: boolean }) {
  const [collapsedPref, setCollapsedPref] = useState(readCollapsed);
  const collapsed = forceCollapsed || collapsedPref;
  const [searching, setSearching] = useState(false);
  const match = useMatch('/projects/:projectId/*');
  const projectId = match?.params.projectId ?? '';
  const project = useProject(projectId);
  const tools = useMyToolLevels(projectId);
  const nav = project.data && projectId ? projectNav(project.data, tools.data) : null;
  useHotkeys([['mod+K', () => setSearching(true)]], []);

  const toggle = () => {
    const next = !collapsedPref;
    setCollapsedPref(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0');
    } catch {
      // Tarayıcı depolaması kapalıysa yalnızca bu oturumda
    }
  };

  return (
    <aside className={`apc-sidebar${collapsed ? ' is-collapsed' : ''}`} aria-label="Sidebar">
      <div className="apc-side-top">
        <span
          className={`apc-wordmark${collapsed ? ' is-compact' : ''}`}
          role="img"
          aria-label="Ahen Project Center"
        >
          <span className="apc-wordmark-brand" aria-hidden>
            Ahen
          </span>
          <span className="apc-wordmark-name" aria-hidden>
            Project Center
          </span>
        </span>
        {!forceCollapsed && (
          <button
            type="button"
            className="apc-iconbtn"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            onClick={toggle}
          >
            <Icon name="sidebar" size={18} />
          </button>
        )}
      </div>

      <ProjectCard
        project={projectId ? (project.data ?? null) : null}
        loading={!!projectId && project.isPending}
        collapsed={collapsed}
      />

      <Hint label="Search or jump to (Ctrl K)" show={collapsed}>
        <button
          type="button"
          className="apc-side-search"
          aria-label="Search or jump to"
          aria-keyshortcuts="Control+K"
          onClick={() => setSearching(true)}
          style={collapsed ? { width: 40, padding: 0, justifyContent: 'center' } : undefined}
        >
          <Icon name="search" size={16} />
          {!collapsed && (
            <>
              <span>Search or jump to</span>
              <kbd className="apc-side-kbd">Ctrl K</kbd>
            </>
          )}
        </button>
      </Hint>

      <nav className="apc-side-scroll" aria-label="Main">
        {!projectId && (
          <Item
            item={{ to: '/', label: 'Projects', icon: 'apps', end: true }}
            collapsed={collapsed}
          />
        )}
        {nav && (
          <>
            {nav.main.map((i) => (
              <Item key={i.to} item={i} collapsed={collapsed} />
            ))}
            {collapsed ? (
              <hr className="apc-side-rule" />
            ) : (
              <div className="apc-side-section">Project</div>
            )}
            {nav.project.map((i) => (
              <Item key={i.to} item={i} collapsed={collapsed} />
            ))}
          </>
        )}
      </nav>

      <div className="apc-side-foot">
        {nav?.footer.map((i) => (
          <Item key={i.to} item={i} collapsed={collapsed} />
        ))}
        <UserRow collapsed={collapsed} />
      </div>

      <SearchModal
        opened={searching}
        onClose={() => setSearching(false)}
        project={projectId ? (project.data ?? null) : null}
        nav={nav}
      />
    </aside>
  );
}

function Hint({ label, show, children }: { label: string; show: boolean; children: ReactNode }) {
  return show ? (
    <Tooltip label={label} position="right" withinPortal>
      {children}
    </Tooltip>
  ) : (
    children
  );
}

function Item({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  return (
    <Hint label={item.label} show={collapsed}>
      <NavLink
        to={item.to}
        end={item.end ?? false}
        className="apc-side-item"
        {...(collapsed && { 'aria-label': item.label })}
      >
        <Icon name={item.icon} size={18} />
        {!collapsed && <span className="apc-side-label">{item.label}</span>}
      </NavLink>
    </Hint>
  );
}

function ProjectCard({
  project,
  loading,
  collapsed,
}: {
  project: Project | null;
  loading: boolean;
  collapsed: boolean;
}) {
  const projects = useProjects();
  const navigate = useNavigate();
  if (loading) return <Skeleton h={50} radius="lg" />;
  const others = sortByName(projects.data ?? []).filter((p) => p.id !== project?.id);
  return (
    <Menu position={collapsed ? 'right-start' : 'bottom-start'} width={260} withinPortal>
      <Menu.Target>
        <button
          type="button"
          className="apc-side-project"
          aria-label={project ? `Project: ${project.name}. Switch project` : 'Choose a project'}
          data-testid="project-card"
        >
          <span className="apc-side-project-tile" aria-hidden>
            {project ? projectInitials(project.code) : <Icon name="apps" size={16} />}
          </span>
          {!collapsed && (
            <>
              <span className="apc-side-project-text">
                <span className="apc-side-project-name">{project?.name ?? 'Choose a project'}</span>
                {project && <span className="apc-side-project-code">{project.code}</span>}
              </span>
              <span className="apc-side-project-chev">
                <Icon name="chevron-down" size={16} />
              </span>
            </>
          )}
        </button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item onClick={() => void navigate('/')} leftSection={<Icon name="apps" size={16} />}>
          All projects
        </Menu.Item>
        {others.length > 0 && <Menu.Label>Switch to</Menu.Label>}
        {others.slice(0, 12).map((p) => (
          <Menu.Item key={p.id} onClick={() => void navigate(`/projects/${p.id}`)}>
            <Text size="sm" truncate>
              {p.name}
            </Text>
            <Text size="xs" c="dimmed" className="apc-mono">
              {p.code}
            </Text>
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}

function UserRow({ collapsed }: { collapsed: boolean }) {
  const auth = useAuth();
  const me = useMe();
  const name = me.data ? (me.data.name ?? me.data.username) : null;
  const initials = (name ?? '?')
    .split(/\s+/)
    .map((w) => w.slice(0, 1))
    .slice(0, 2)
    .join('')
    .toLocaleUpperCase('tr');
  return (
    <div className="apc-side-user">
      <Hint label={name ?? ''} show={collapsed && !!name}>
        <span className="apc-side-avatar" aria-hidden>
          {initials}
        </span>
      </Hint>
      {!collapsed && (
        <span className="apc-side-user-text">
          {me.isPending ? (
            <Skeleton h={14} w={110} />
          ) : (
            <span className="apc-side-user-name" data-testid="current-user">
              {name ?? "Couldn't load your profile"}
            </span>
          )}
        </span>
      )}
      {collapsed && name && <VisuallyHidden data-testid="current-user">{name}</VisuallyHidden>}
      <span className="apc-side-user-actions">
        {me.data && <NotificationBell />}
        <Hint label="Sign out" show>
          <button
            type="button"
            className="apc-iconbtn"
            aria-label="Sign out"
            onClick={() => void auth.signoutRedirect()}
          >
            <Icon name="logout" size={18} />
          </button>
        </Hint>
      </span>
    </div>
  );
}

/**
 * "Search or jump to" (Ctrl K): proje içinde dosya araması sayfasına gider, modüllere ve
 * projelere atlar. Tam komut paleti (Issue, RFI, kişi) U5 diliminde.
 */
function SearchModal({
  opened,
  onClose,
  project,
  nav,
}: {
  opened: boolean;
  onClose: () => void;
  project: Project | null;
  nav: ReturnType<typeof projectNav> | null;
}) {
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  const projects = useProjects();
  const key = searchKey(q.trim());
  const go = (to: string) => {
    onClose();
    setQ('');
    void navigate(to);
  };
  const targets = [
    ...(nav ? [...nav.main, ...nav.project, ...nav.footer] : []).map((i) => ({
      to: i.to,
      label: i.label,
      hint: project?.code ?? '',
    })),
    ...sortByName(projects.data ?? []).map((p) => ({
      to: `/projects/${p.id}`,
      label: p.name,
      hint: p.code,
    })),
  ].filter((t) => !key || searchKey(t.label).includes(key) || searchKey(t.hint).includes(key));
  return (
    <Modal opened={opened} onClose={onClose} title="Search or jump to" size="lg">
      <Stack gap="xs">
        <TextInput
          label="Search"
          placeholder={
            project ? 'Search files and folders, or jump to a page' : 'Jump to a project'
          }
          data-autofocus
          leftSection={<Icon name="search" size={16} />}
          value={q}
          onChange={(e) => {
            const value = e.currentTarget.value;
            setQ(value);
          }}
          onKeyDown={(e) => {
            const text = e.currentTarget.value.trim();
            if (e.key !== 'Enter' || !text) return;
            if (project) go(`/projects/${project.id}/search?q=${encodeURIComponent(text)}`);
            else if (targets[0]) go(targets[0].to);
          }}
        />
        {project && q.trim() && (
          <Text size="xs" c="dimmed">
            Press Enter to search files and folders in {project.name}.
          </Text>
        )}
        <Stack gap={2} role="list" aria-label="Jump to">
          {targets.slice(0, 10).map((t) => (
            <UnstyledButton
              key={t.to}
              role="listitem"
              className="apc-side-item"
              onClick={() => go(t.to)}
            >
              <span className="apc-side-label">{t.label}</span>
              <span className="apc-side-count apc-mono">{t.hint}</span>
            </UnstyledButton>
          ))}
        </Stack>
      </Stack>
    </Modal>
  );
}
