import { Container, Stack, Text, Title } from '@mantine/core';

export function ProjectsPage() {
  return (
    <Container size="lg" py="md">
      <Stack>
        <Title order={1}>Projeler</Title>
        <Text c="dimmed">Henüz bir projeye üye değilsiniz.</Text>
      </Stack>
    </Container>
  );
}
