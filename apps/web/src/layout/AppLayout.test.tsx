import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../routes.js';
import { fakeAuth, renderWithProviders } from '../test/render.js';

const mocks = vi.hoisted(() => ({ auth: {} as ReturnType<typeof fakeAuth> }));
vi.mock('react-oidc-context', () => ({ useAuth: () => mocks.auth }));

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

const signedIn = () =>
  fakeAuth({ isAuthenticated: true, user: { access_token: 'tok-123', profile: { sub: 'kc-1' } } });

describe('AppLayout', () => {
  afterEach(() => vi.unstubAllGlobals());

  it("kullanıcı adını /me'den gösterir ve token'ı gönderir", async () => {
    mocks.auth = signedIn();
    const fetch = mockFetch(200, {
      id: '0193a5b0-0000-7000-8000-000000000001',
      username: 'editor',
      email: 'editor@cde.local',
      name: 'Mehmet Düzenleyici',
      canCreateProjects: false,
    });
    renderWithProviders(<AppRoutes />);

    expect(await screen.findByText('Mehmet Düzenleyici')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Projeler' })).toBeInTheDocument();
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/me');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer tok-123');
  });

  it('/me başarısız olursa uyarı metni gösterir', async () => {
    mocks.auth = signedIn();
    mockFetch(500, { error: 'x' });
    renderWithProviders(<AppRoutes />);
    expect(await screen.findByText('Kullanıcı bilgisi alınamadı')).toBeInTheDocument();
  });

  it('Çıkış yap düğmesi Keycloak çıkışını başlatır', async () => {
    mocks.auth = signedIn();
    mockFetch(200, {
      id: '0193a5b0-0000-7000-8000-000000000001',
      username: 'u',
      email: null,
      name: null,
      canCreateProjects: false,
    });
    renderWithProviders(<AppRoutes />);
    await userEvent.click(screen.getByRole('button', { name: 'Çıkış yap' }));
    expect(mocks.auth.signoutRedirect).toHaveBeenCalledTimes(1);
  });

  it('bilinmeyen adreste bulunamadı sayfası gösterir', async () => {
    mocks.auth = signedIn();
    mockFetch(200, {
      id: '0193a5b0-0000-7000-8000-000000000001',
      username: 'u',
      email: null,
      name: null,
      canCreateProjects: false,
    });
    renderWithProviders(<AppRoutes />, { route: '/yok-boyle-bir-sayfa' });
    expect(screen.getByRole('heading', { name: 'Sayfa bulunamadı' })).toBeInTheDocument();
  });
});
