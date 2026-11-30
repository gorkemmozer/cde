// Rol bazlı görünürlük: düğmeler yalnızca yetkisi olana görünür.
import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../routes.js';
import { fakeAuth, ME, mockApi, renderWithProviders } from '../test/render.js';

vi.mock('react-oidc-context', () => ({
  useAuth: () =>
    fakeAuth({ isAuthenticated: true, user: { access_token: 't', profile: { sub: 's' } } }),
}));

const P = '0193a5b0-0000-7000-8000-0000000000a1';
const ROOT = '0193a5b0-0000-7000-8000-0000000000b1';
const project = (myRole: string) => ({
  id: P,
  name: 'Bulgari Bar',
  code: 'BLG-01',
  description: null,
  rootFolderId: ROOT,
  myRole,
  createdAt: '2026-11-30T10:00:00.000Z',
});
const root = (myRole: string) => ({
  folder: {
    id: ROOT,
    parentId: null,
    name: 'Proje Dosyaları',
    myRole,
    createdAt: '2026-11-30T10:00:00.000Z',
  },
  path: [{ id: ROOT, name: 'Proje Dosyaları' }],
  folders: [],
  documents: [],
});
const members = [
  { userId: ME.id, username: 'editor', name: 'Mehmet', email: 'e@x', role: 'viewer' },
];

describe('rol bazlı görünürlük', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('"Yeni proje" yalnızca project-creator rolüne görünür', async () => {
    mockApi({
      'GET /api/me': [200, { ...ME, canCreateProjects: true }],
      'GET /api/projects': [200, [project('admin')]],
    });
    const { unmount } = renderWithProviders(<AppRoutes />);
    expect(await screen.findByRole('button', { name: 'Yeni proje' })).toBeInTheDocument();
    expect(screen.getByText('Yönetici')).toBeInTheDocument();
    unmount();

    mockApi({ 'GET /api/me': [200, ME], 'GET /api/projects': [200, [project('viewer')]] });
    renderWithProviders(<AppRoutes />);
    expect(await screen.findByText('Bulgari Bar')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yeni proje' })).not.toBeInTheDocument();
  });

  it('görüntüleyici "Yeni klasör" görmez, düzenleyici görür', async () => {
    mockApi({
      'GET /api/me': [200, ME],
      [`GET /api/projects/${P}`]: [200, project('viewer')],
      [`GET /api/folders/${ROOT}`]: [200, root('viewer')],
    });
    const { unmount } = renderWithProviders(<AppRoutes />, { route: `/projects/${P}` });
    expect(await screen.findByText('Bu klasör boş.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yeni klasör' })).not.toBeInTheDocument();
    unmount();

    mockApi({
      'GET /api/me': [200, ME],
      [`GET /api/projects/${P}`]: [200, project('editor')],
      [`GET /api/folders/${ROOT}`]: [200, root('editor')],
    });
    renderWithProviders(<AppRoutes />, { route: `/projects/${P}` });
    expect(await screen.findByRole('button', { name: 'Yeni klasör' })).toBeInTheDocument();
  });

  it('yönetici olmayan üye ekleyemez ve rolleri değiştiremez', async () => {
    mockApi({
      'GET /api/me': [200, ME],
      [`GET /api/projects/${P}`]: [200, project('editor')],
      [`GET /api/projects/${P}/members`]: [200, members],
    });
    renderWithProviders(<AppRoutes />, { route: `/projects/${P}/members` });
    expect(await screen.findByTestId('member-editor')).toHaveTextContent('Görüntüleyici');
    expect(screen.queryByRole('button', { name: 'Üye ekle' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Çıkar' })).not.toBeInTheDocument();
  });

  it('API hatası Türkçe mesajla gösterilir', async () => {
    mockApi({
      'GET /api/me': [200, ME],
      [`GET /api/projects/${P}`]: [404, { error: 'not_found', message: 'Proje bulunamadı' }],
    });
    renderWithProviders(<AppRoutes />, { route: `/projects/${P}` });
    expect(await screen.findByRole('alert')).toHaveTextContent('Proje bulunamadı');
  });
});
