import { Route, Routes } from 'react-router';
import { AppLayout } from './layout/AppLayout.js';
import { NotFoundPage } from './pages/NotFoundPage.js';
import { FolderBrowser } from './pages/project/FolderBrowser.js';
import { MembersPage } from './pages/project/MembersPage.js';
import { ProjectLayout } from './pages/project/ProjectLayout.js';
import { ProjectsPage } from './pages/ProjectsPage.js';
import { lazy, Suspense } from 'react';
import { Center, Loader } from '@mantine/core';

// Görüntüleyici three.js ve That Open'ı getirir (birkaç MB); ana pakete girmesin
const ViewerPage = lazy(() =>
  import('./pages/viewer/ViewerPage.js').then((m) => ({ default: m.ViewerPage })),
);

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<ProjectsPage />} />
        <Route path="projects/:projectId" element={<ProjectLayout />}>
          <Route index element={<FolderBrowser />} />
          <Route path="folders/:folderId" element={<FolderBrowser />} />
          <Route path="members" element={<MembersPage />} />
        </Route>
        <Route
          path="projects/:projectId/view/:versionId"
          element={
            <Suspense
              fallback={
                <Center h={300}>
                  <Loader aria-label="Görüntüleyici yükleniyor" />
                </Center>
              }
            >
              <ViewerPage />
            </Suspense>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
