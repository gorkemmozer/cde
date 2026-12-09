import { PROJECT_TYPE_LABELS, type Project } from '@cde/shared';
import { Button, Skeleton, TextInput } from '@mantine/core';
import { useState } from 'react';
import { Link } from 'react-router';
import { useMe, useProjects } from '../api/hooks.js';
import { EmptyState } from '../components/apc/EmptyState.js';
import { PageHeader } from '../components/apc/PageHeader.js';
import { Segmented } from '../components/apc/Segmented.js';
import { ErrorAlert } from '../components/ErrorAlert.js';
import { Icon } from '../components/Icon.js';
import { projectInitials } from '../layout/Sidebar.js';
import { CreateProjectModal } from './CreateProjectModal.js';
import { filterProjects, projectDates, type ProjectsView } from './projects-list.js';

/** Ana sayfa (ADR 0031 U6): üye olunan projeler, yönetilenler görünümü ve ad/kod süzgeci */
export function ProjectsPage() {
  const projects = useProjects();
  const me = useMe();
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState<ProjectsView>('all');
  const [q, setQ] = useState('');
  const all = projects.data ?? [];
  const shown = filterProjects(all, view, q);
  const canCreate = me.data?.canCreateProjects ?? false;
  const adminCount = all.filter((p) => p.isAdmin).length;

  return (
    <div className="apc-page">
      <PageHeader
        title="Projects"
        meta={projects.data && `${all.length} ${all.length === 1 ? 'project' : 'projects'}`}
        actions={
          canCreate && (
            <Button leftSection={<Icon name="plus" size={16} />} onClick={() => setCreating(true)}>
              New project
            </Button>
          )
        }
        views={
          adminCount > 0 && (
            <Segmented
              label="Projects view"
              value={view}
              onChange={setView}
              options={[
                { value: 'all', label: 'All', count: all.length },
                { value: 'admin', label: 'I administer', count: adminCount },
              ]}
            />
          )
        }
        filters={
          all.length > 0 && (
            <TextInput
              size="sm"
              w={240}
              aria-label="Filter projects"
              placeholder="Filter by name or code"
              leftSection={<Icon name="search" size={16} />}
              value={q}
              onChange={(e) => {
                const value = e.currentTarget.value;
                setQ(value);
              }}
            />
          )
        }
      />
      <div className="apc-page-content">
        <ErrorAlert error={projects.error} />
        {projects.isPending && (
          <div className="apc-project-grid">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} h={132} radius="md" />
            ))}
          </div>
        )}
        {projects.data?.length === 0 && (
          <EmptyState
            icon="apps"
            title="You are not in any projects yet"
            action={
              canCreate && (
                <Button variant="default" onClick={() => setCreating(true)}>
                  Create a project
                </Button>
              )
            }
          >
            A project administrator adds you to a project; it then appears here.
          </EmptyState>
        )}
        {all.length > 0 && shown.length === 0 && (
          <EmptyState icon="search" title="No projects match">
            Try another name or code.
          </EmptyState>
        )}
        {shown.length > 0 && (
          <ul className="apc-project-grid" aria-label="Projects">
            {shown.map((p) => (
              <li key={p.id}>
                <ProjectCard project={p} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <CreateProjectModal opened={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

function ProjectCard({ project: p }: { project: Project }) {
  const dates = projectDates(p);
  return (
    <Link to={`/projects/${p.id}`} className="apc-project-card" aria-label={p.name}>
      <span className="apc-project-card-head">
        <span className="apc-side-project-tile" aria-hidden>
          {projectInitials(p.code)}
        </span>
        <span className="apc-project-card-title">
          <span className="apc-project-card-name">{p.name}</span>
          <span className="apc-project-card-code">{p.code}</span>
        </span>
        {p.isAdmin && <span className="apc-badge apc-badge-info">Project admin</span>}
      </span>
      {p.description && <span className="apc-project-card-desc">{p.description}</span>}
      {(p.type ?? dates) && (
        <span className="apc-project-card-meta">
          {p.type && <span>{PROJECT_TYPE_LABELS[p.type]}</span>}
          {dates && <span className="apc-mono">{dates}</span>}
        </span>
      )}
    </Link>
  );
}
