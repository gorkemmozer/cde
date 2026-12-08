import { Stack, Text, Title } from '@mantine/core';

export function NotFoundPage() {
  return (
    <Stack gap="xs">
      <Title order={1}>Page not found</Title>
      <Text c="dimmed">The page you are looking for doesn't exist.</Text>
    </Stack>
  );
}
