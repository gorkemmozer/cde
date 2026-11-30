import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { AuthProvider } from 'react-oidc-context';
import { BrowserRouter } from 'react-router';
import { oidcConfig } from './auth/oidc.js';
import { RequireAuth } from './auth/RequireAuth.js';
import { AppRoutes } from './routes.js';

export function App() {
  const [queryClient] = useState(
    () =>
      new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }),
  );
  return (
    <MantineProvider>
      <AuthProvider {...oidcConfig}>
        <RequireAuth>
          <QueryClientProvider client={queryClient}>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </QueryClientProvider>
        </RequireAuth>
      </AuthProvider>
    </MantineProvider>
  );
}
