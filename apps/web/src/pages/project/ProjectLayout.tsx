import { canProject } from '@cde/shared';
import { Anchor, Button, Skeleton, Stack } from '@mantine/core';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { useArchiveProject, useProject } from '../../api/hooks.js';
import { PageHeader } from '../../components/apc/PageHeader.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';

/** Proje sayfalarının başlıkları (Files, Issues ve RFI kendi sayfa başlığını çizer; proje adı kenar çubuğunda) */
const TITLES: [RegExp, string][] = [
  [/\/members$/, 'People'],
  [/\/search$/, 'Search'],
  [/\/permissions$/, 'Permission report'],
  [/\/activity$/, 'Activity log'],
  [/\/settings$/, 'Project settings'],
];

/**
 * Proje kabuğu: proje verisini alt sayfalara verir. Üst bar ve proje sekmeleri yok (ADR 0031);
 * proje kenar çubuğundaki kartta, modüller kenar çubuğunda.
 */
export function ProjectLayout() {
  const { projectId = '' } = useParams();
  const project = useProject(projectId);
  const location = useLocation();
  const navigate = useNavigate();
  const archive = useArchiveProject();
  const title = TITLES.find(([re]) => re.test(location.pathname))?.[1] ?? null;

  if (project.error) {
    return (
      <Stack>
        <ErrorAlert error={project.error} />
        <Anchor component={Link} to="/">
          Back to projects
        </Anchor>
      </Stack>
    );
  }
  if (!project.data) return <Skeleton h={32} w={300} />;
  const p = project.data;
  // Liste sayfaları (Files, Issues, RFI) kendi sayfa başlığını çizer ve sheet'i doldurur
  if (!title) return <Outlet context={p} />;
  return (
    <div className="apc-page">
      <PageHeader
        title={title}
        actions={
          title === 'Project settings' &&
          canProject(p, 'project.manage') && (
            <Button
              variant="subtle"
              color="red"
              loading={archive.isPending}
              onClick={() => {
                if (window.confirm(`Archive "${p.name}"? It will leave the project list.`))
                  archive.mutate(p.id, { onSuccess: () => void navigate('/') });
              }}
            >
              Archive project
            </Button>
          )
        }
      />
      <div className="apc-page-content">
        <Outlet context={p} />
      </div>
    </div>
  );
}
