import { AppShell, Button, Group, Skeleton, Text, Title } from '@mantine/core';
import { useAuth } from 'react-oidc-context';
import { Outlet } from 'react-router';
import { useMe } from '../api/hooks.js';
import { NotificationBell } from '../components/NotificationBell.js';

export function AppLayout() {
  const auth = useAuth();
  const me = useMe();

  return (
    <AppShell header={{ height: 56 }} padding="md">
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between">
          <Title order={3}>CDE</Title>
          <Group>
            {me.data && <NotificationBell />}
            {me.isPending ? (
              <Skeleton h={16} w={120} />
            ) : (
              <Text data-testid="current-user">
                {me.data ? (me.data.name ?? me.data.username) : 'Kullanıcı bilgisi alınamadı'}
              </Text>
            )}
            <Button variant="default" size="xs" onClick={() => void auth.signoutRedirect()}>
              Çıkış yap
            </Button>
          </Group>
        </Group>
      </AppShell.Header>
      <AppShell.Main>
        <Outlet />
      </AppShell.Main>
    </AppShell>
  );
}
