import { Outlet, useMatch } from 'react-router';
import { Sidebar } from './Sidebar.js';

/**
 * Uygulama kabuğu (Tasarım Sistemi 2, ADR 0031): taş zemin üzerinde kenar çubuğu ve içe çekilmiş
 * beyaz sayfa ("sheet"); üst bar yok. Görüntüleyicide kenar çubuğu dar, sayfa kenar boşluğu az.
 */
export function AppLayout() {
  const viewer = useMatch('/projects/:projectId/:kind/:versionId');
  const isViewer = viewer !== null && ['view', 'pdf', 'compare'].includes(viewer.params.kind ?? '');
  return (
    <div className="apc-shell">
      <Sidebar forceCollapsed={isViewer} />
      <main className="apc-sheet">
        <div className={`apc-sheet-scroll${isViewer ? ' is-viewer' : ''}`}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
