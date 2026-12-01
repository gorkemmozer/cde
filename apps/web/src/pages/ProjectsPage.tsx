import {
  Badge,
  Button,
  Card,
  Container,
  Group,
  SimpleGrid,
  Skeleton,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { useState } from 'react';
import { Link } from 'react-router';
import { useMe, useProjects } from '../api/hooks.js';
import { ErrorAlert } from '../components/ErrorAlert.js';
import { CreateProjectModal } from './CreateProjectModal.js';

export function ProjectsPage() {
  const projects = useProjects();
  const me = useMe();
  const [creating, setCreating] = useState(false);

  return (
    <Container size="lg" py="md">
      <Stack>
        <Group justify="space-between">
          <Title order={1}>Projeler</Title>
          {me.data?.canCreateProjects && (
            <Button onClick={() => setCreating(true)}>Yeni proje</Button>
          )}
        </Group>

        <ErrorAlert error={projects.error} />
        {projects.isPending && <Skeleton h={100} />}
        {projects.data?.length === 0 && <Text c="dimmed">Henüz bir projeye üye değilsiniz.</Text>}

        <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }}>
          {projects.data?.map((p) => (
            <Card
              key={p.id}
              component={Link}
              to={`/projects/${p.id}`}
              withBorder
              padding="lg"
              aria-label={p.name}
            >
              <Group justify="space-between" mb="xs" wrap="nowrap" align="flex-start">
                <Text fw={600}>{p.name}</Text>
                {p.isAdmin && (
                  <Badge variant="light" style={{ flexShrink: 0 }}>
                    Proje yöneticisi
                  </Badge>
                )}
              </Group>
              <Text size="sm" c="dimmed">
                {p.code}
              </Text>
              {p.description && (
                <Text size="sm" mt="xs" lineClamp={2}>
                  {p.description}
                </Text>
              )}
            </Card>
          ))}
        </SimpleGrid>
      </Stack>
      <CreateProjectModal opened={creating} onClose={() => setCreating(false)} />
    </Container>
  );
}
