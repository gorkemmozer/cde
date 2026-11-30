import { meResponseSchema } from '@cde/shared';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from 'react-oidc-context';
import { apiFetch } from './client.js';

export function useMe() {
  const auth = useAuth();
  return useQuery({
    queryKey: ['me', auth.user?.profile.sub],
    queryFn: () =>
      apiFetch(
        '/me',
        () => auth.user?.access_token,
        (d) => meResponseSchema.parse(d),
      ),
    enabled: auth.isAuthenticated,
  });
}
