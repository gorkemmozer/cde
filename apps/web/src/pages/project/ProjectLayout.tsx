import { canProject } from '@cde/shared';
import { ProjectAvatar } from './ProjectInfo.js';
import {
  Anchor,
  Badge,
  Button,
  Container,
  Group,
  Skeleton,
  Stack,
  Tabs,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { useArchiveProject, useMyToolLevels, useProject } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';

export function ProjectLayout() {
  const { projectId = '' } = useParams();
  const project = useProject(projectId);
  const navigate = useNavigate();
  const location = useLocation();
  const archive = useArchiveProject();
  const tools = useMyToolLevels(projectId);
  const tab = location.pathname.includes('/issues')
    ? 'issues'
    : location.pathname.includes('/rfis')
      ? 'rfis'
      : ((['members', 'search', 'permissions', 'activity', 'settings'] as const).find((t) =>
          location.pathname.endsWith(`/${t}`),
        ) ?? 'files');

  if (project.error) {
    return (
      <Container size="lg" py="md">
        <ErrorAlert error={project.error} />
        <Anchor component={Link} to="/" mt="md">
          Projelere dön
        </Anchor>
      </Container>
    );
  }

  return (
    <Container size="lg" py="md">
      <Stack>
        <Anchor component={Link} to="/" size="sm">
          ← Projeler
        </Anchor>
        {project.data ? (
          <Group gap="sm">
            <ProjectAvatar project={project.data} />
            <Title order={2}>{project.data.name}</Title>
            <Text c="dimmed">{project.data.code}</Text>
            {project.data.isAdmin && <Badge variant="light">Proje yöneticisi</Badge>}
            {canProject(project.data, 'project.manage') && (
              <Button
                ml="auto"
                size="xs"
                variant="subtle"
                color="red"
                loading={archive.isPending}
                onClick={() => {
                  if (
                    window.confirm(`"${project.data.name}" arşivlensin mi? Proje listeden kalkar.`)
                  )
                    archive.mutate(project.data.id, { onSuccess: () => void navigate('/') });
                }}
              >
                Projeyi arşivle
              </Button>
            )}
          </Group>
        ) : (
          <Skeleton h={32} w={300} />
        )}
        <Tabs value={tab} onChange={(v) => void navigate(v === 'files' ? '.' : (v ?? '.'))}>
          <Tabs.List>
            <Tabs.Tab value="files">Dosyalar</Tabs.Tab>
            {tools.data && tools.data.issues !== 'none' && (
              <Tabs.Tab value="issues">Issues</Tabs.Tab>
            )}
            {tools.data && tools.data.rfis !== 'none' && <Tabs.Tab value="rfis">RFI</Tabs.Tab>}
            <Tabs.Tab value="members">Üyeler</Tabs.Tab>
            <Tabs.Tab value="search">Arama</Tabs.Tab>
            {project.data && canProject(project.data, 'member.manage') && (
              <Tabs.Tab value="permissions">Yetki raporu</Tabs.Tab>
            )}
            {project.data && canProject(project.data, 'project.manage') && (
              <Tabs.Tab value="activity">İşlem kaydı</Tabs.Tab>
            )}
            {project.data && canProject(project.data, 'member.manage') && (
              <Tabs.Tab value="settings">Ayarlar</Tabs.Tab>
            )}
            <TextInput
              ml="auto"
              size="xs"
              w={240}
              placeholder="Projede ara (Enter)"
              aria-label="Projede ara"
              onKeyDown={(e) => {
                const q = e.currentTarget.value.trim();
                if (e.key === 'Enter' && q) void navigate(`search?q=${encodeURIComponent(q)}`);
              }}
            />
          </Tabs.List>
        </Tabs>
        {project.data && <Outlet context={project.data} />}
      </Stack>
    </Container>
  );
}
