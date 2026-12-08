import { Center, Loader } from '@mantine/core';
import { lazy, Suspense, type ReactNode } from 'react';
import { Route, Routes } from 'react-router';
import { AppLayout } from './layout/AppLayout.js';
import { NotFoundPage } from './pages/NotFoundPage.js';
import { FolderBrowser } from './pages/project/FolderBrowser.js';
import { MembersPage } from './pages/project/MembersPage.js';
import { PermissionReportPage } from './pages/project/PermissionReportPage.js';
import { ActivityLogPage } from './pages/project/ActivityLogPage.js';
import { ProjectSettingsPage } from './pages/project/ProjectSettingsPage.js';
import { IssuesPage } from './pages/project/issues/IssuesPage.js';
import { RfisPage } from './pages/project/rfis/RfisPage.js';
import { ProjectLayout } from './pages/project/ProjectLayout.js';
import { SearchPage } from './pages/project/SearchPage.js';
import { ProjectsPage } from './pages/ProjectsPage.js';

// Görüntüleyiciler ağır kütüphaneler getirir (three.js + That Open ≈3 MB, pdf.js); ana pakete
// girmesinler ve soğuk CI'da Vite'ı test sırasında yeniden yüklemeye zorlamasınlar (roadmap §5.12/71)
const ViewerPage = lazy(() =>
  import('./pages/viewer/ViewerPage.js').then((m) => ({ default: m.ViewerPage })),
);
const ComparePage = lazy(() =>
  import('./pages/viewer/ComparePage.js').then((m) => ({ default: m.ComparePage })),
);
const PdfViewerPage = lazy(() =>
  import('./pages/viewer/PdfViewerPage.js').then((m) => ({ default: m.PdfViewerPage })),
);

const lazyPage = (page: ReactNode) => (
  <Suspense
    fallback={
      <Center h={300}>
        <Loader aria-label="Görüntüleyici yükleniyor" />
      </Center>
    }
  >
    {page}
  </Suspense>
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
          <Route path="search" element={<SearchPage />} />
          <Route path="permissions" element={<PermissionReportPage />} />
          <Route path="activity" element={<ActivityLogPage />} />
          <Route path="settings" element={<ProjectSettingsPage />} />
          <Route path="issues" element={<IssuesPage />} />
          <Route path="issues/:issueId" element={<IssuesPage />} />
          <Route path="rfis" element={<RfisPage />} />
          <Route path="rfis/:rfiId" element={<RfisPage />} />
        </Route>
        <Route path="projects/:projectId/view/:versionId" element={lazyPage(<ViewerPage />)} />
        <Route path="projects/:projectId/pdf/:versionId" element={lazyPage(<PdfViewerPage />)} />
        <Route path="projects/:projectId/compare/:versionId" element={lazyPage(<ComparePage />)} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
