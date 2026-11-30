import { Route, Routes } from 'react-router';
import { AppLayout } from './layout/AppLayout.js';
import { NotFoundPage } from './pages/NotFoundPage.js';
import { FolderBrowser } from './pages/project/FolderBrowser.js';
import { MembersPage } from './pages/project/MembersPage.js';
import { ProjectLayout } from './pages/project/ProjectLayout.js';
import { ProjectsPage } from './pages/ProjectsPage.js';
import { ViewerPage } from './pages/viewer/ViewerPage.js';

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
        <Route path="projects/:projectId/view/:versionId" element={<ViewerPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
