import { Button, Center, Loader, Stack, Text } from '@mantine/core';
import { useEffect, useRef, type ReactNode } from 'react';
import { hasAuthParams, useAuth } from 'react-oidc-context';

/**
 * Oturum yoksa Keycloak'a yönlendirir. Hata olursa otomatik tekrar denemez
 * (yönlendirme döngüsünü önlemek için), kullanıcıya düğme gösterir.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const redirecting = useRef(false);

  const shouldRedirect =
    !hasAuthParams() &&
    !auth.isAuthenticated &&
    !auth.activeNavigator &&
    !auth.isLoading &&
    !auth.error;

  useEffect(() => {
    if (shouldRedirect && !redirecting.current) {
      redirecting.current = true;
      void auth.signinRedirect();
    }
  }, [shouldRedirect, auth]);

  if (auth.error) {
    return (
      <Center h="100vh">
        <Stack align="center">
          <Text c="red">Could not sign in: {auth.error.message}</Text>
          <Button onClick={() => void auth.signinRedirect()}>Try again</Button>
        </Stack>
      </Center>
    );
  }

  if (!auth.isAuthenticated) {
    return (
      <Center h="100vh">
        <Loader aria-label="Signing in" />
      </Center>
    );
  }

  return children;
}
