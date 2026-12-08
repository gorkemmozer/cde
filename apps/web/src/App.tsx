import { MantineProvider } from '@mantine/core';
import { apcTheme } from './theme/theme.js';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { AuthProvider } from 'react-oidc-context';
import { ApiError } from './api/client.js';
import { BrowserRouter } from 'react-router';
import { oidcConfig } from './auth/oidc.js';
import { RequireAuth } from './auth/RequireAuth.js';
import { AppRoutes } from './routes.js';

export function App() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // 4xx (yetki, bulunamadı) tekrar denenmez
            retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );
  return (
    <MantineProvider theme={apcTheme} defaultColorScheme="auto">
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
