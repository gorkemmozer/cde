import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { ProjectsPage } from './pages/ProjectsPage.js';

export function App() {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <MantineProvider>
      <QueryClientProvider client={queryClient}>
        <ProjectsPage />
      </QueryClientProvider>
    </MantineProvider>
  );
}
