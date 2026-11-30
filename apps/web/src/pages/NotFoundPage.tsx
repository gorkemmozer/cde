import { Container, Text, Title } from '@mantine/core';

export function NotFoundPage() {
  return (
    <Container py="xl">
      <Title order={2}>Sayfa bulunamadı</Title>
      <Text c="dimmed">Aradığınız sayfa mevcut değil.</Text>
    </Container>
  );
}
