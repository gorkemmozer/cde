import { canProject } from '@cde/shared';
import { ProjectAvatar } from './ProjectInfo.js';
import { Anchor, Badge, Button, Group, Skeleton, Stack, Text, Title } from '@mantine/core';
import { Link, Outlet, useNavigate, useParams } from 'react-router';
import { useArchiveProject, useProject } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';

export function ProjectLayout() {
  const { projectId = '' } = useParams();
  const project = useProject(projectId);
  const navigate = useNavigate();
  const archive = useArchiveProject();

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

  return (
    <Stack>
      {project.data ? (
        <Group gap="sm" wrap="nowrap">
          <ProjectAvatar project={project.data} />
          <Title order={1}>{project.data.name}</Title>
          <Text c="dimmed" className="apc-mono">
            {project.data.code}
          </Text>
          {project.data.isAdmin && <Badge variant="light">Project admin</Badge>}
          {canProject(project.data, 'project.manage') && (
            <Button
              ml="auto"
              size="xs"
              variant="subtle"
              color="red"
              loading={archive.isPending}
              onClick={() => {
                if (
                  window.confirm(`Archive "${project.data.name}"? It will leave the project list.`)
                )
                  archive.mutate(project.data.id, { onSuccess: () => void navigate('/') });
              }}
            >
              Archive project
            </Button>
          )}
        </Group>
      ) : (
        <Skeleton h={32} w={300} />
      )}
      {project.data && <Outlet context={project.data} />}
    </Stack>
  );
}
