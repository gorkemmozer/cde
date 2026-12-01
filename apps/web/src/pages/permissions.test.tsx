// Yetki bazlı görünürlük (ADR 0010): düğmeler yalnızca yetkisi olana görünür.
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
const SUB = '0193a5b0-0000-7000-8000-0000000000b2';
const COMPANY = '0193a5b0-0000-7000-8000-0000000000c1';
const project = (isAdmin: boolean) => ({
  id: P,
  name: 'Bulgari Bar',
  code: 'BLG-01',
  description: null,
  rootFolderId: ROOT,
  isAdmin,
  createdAt: '2026-11-30T10:00:00.000Z',
});
const folder = (id: string, name: string, myLevel: string) => ({
  id,
  parentId: id === ROOT ? null : ROOT,
  name,
  myLevel,
  createdAt: '2026-11-30T10:00:00.000Z',
});
const root = (myLevel: string, folders: unknown[] = []) => ({
  folder: folder(ROOT, 'Proje Dosyaları', myLevel),
  path: [{ id: ROOT, name: 'Proje Dosyaları' }],
  folders,
  documents: [],
});
const members = [
  {
    userId: ME.id,
    username: 'editor',
    name: 'Mehmet',
    email: 'e@x',
    isAdmin: false,
    company: { id: COMPANY, name: 'Yapı Çelik A.Ş.' },
    roles: [{ id: '0193a5b0-0000-7000-8000-0000000000d1', name: 'Statik Mühendisi' }],
  },
];
const atRoot = (isAdmin: boolean, body: [number, unknown]) => ({
  'GET /api/me': [200, ME] as [number, unknown],
  [`GET /api/projects/${P}`]: [200, project(isAdmin)] as [number, unknown],
  [`GET /api/folders/${ROOT}`]: body,
});

describe('yetki bazlı görünürlük', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('"Yeni proje" yalnızca project-creator rolüne görünür; yönetici rozeti', async () => {
    mockApi({
      'GET /api/me': [200, { ...ME, canCreateProjects: true }],
      'GET /api/projects': [200, [project(true)]],
    });
    const { unmount } = renderWithProviders(<AppRoutes />);
    expect(await screen.findByRole('button', { name: 'Yeni proje' })).toBeInTheDocument();
    expect(screen.getByText('Proje yöneticisi')).toBeInTheDocument();
    unmount();

    mockApi({ 'GET /api/me': [200, ME], 'GET /api/projects': [200, [project(false)]] });
    renderWithProviders(<AppRoutes />);
    expect(await screen.findByText('Bulgari Bar')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yeni proje' })).not.toBeInTheDocument();
    expect(screen.queryByText('Proje yöneticisi')).not.toBeInTheDocument();
  });

  it('"Görüntüle + İndir" klasör ve dosya ekleyemez; "Oluştur + Yükle" ekler', async () => {
    mockApi(atRoot(false, [200, root('download')]));
    const { unmount } = renderWithProviders(<AppRoutes />, { route: `/projects/${P}` });
    expect(await screen.findByText('Bu klasör boş.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yeni klasör' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dosya yükle' })).not.toBeInTheDocument();
    unmount();

    mockApi(atRoot(false, [200, root('upload')]));
    renderWithProviders(<AppRoutes />, { route: `/projects/${P}` });
    expect(await screen.findByRole('button', { name: 'Yeni klasör' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dosya yükle' })).toBeInTheDocument();
  });

  it('yetkisi olmayan üye kökte bilgilendirilir; yolda kalan klasörde içerik yok uyarısı', async () => {
    mockApi(atRoot(false, [404, { error: 'not_found', message: 'Klasör bulunamadı' }]));
    const { unmount } = renderWithProviders(<AppRoutes />, { route: `/projects/${P}` });
    expect(await screen.findByText(/size henüz klasör yetkisi verilmedi/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    unmount();

    mockApi(atRoot(false, [200, root('none', [folder(SUB, 'Statik', 'view')])]));
    renderWithProviders(<AppRoutes />, { route: `/projects/${P}` });
    expect(await screen.findByText(/içeriğini görme yetkiniz yok/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Statik/ })).toBeInTheDocument();
    expect(screen.queryByText('Bu klasör boş.')).not.toBeInTheDocument();
  });

  it('yönetici olmayan üye ekleyemez ve üyeleri değiştiremez; şirket ve roller görünür', async () => {
    mockApi({
      'GET /api/me': [200, ME],
      [`GET /api/projects/${P}`]: [200, project(false)],
      [`GET /api/projects/${P}/members`]: [200, members],
      'GET /api/companies': [200, []],
      'GET /api/roles': [200, []],
    });
    renderWithProviders(<AppRoutes />, { route: `/projects/${P}/members` });
    const row = await screen.findByTestId('member-editor');
    expect(row).toHaveTextContent('Yapı Çelik A.Ş.');
    expect(row).toHaveTextContent('Statik Mühendisi');
    expect(screen.queryByRole('button', { name: 'Üye ekle' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Çıkar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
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
