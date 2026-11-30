import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../routes.js';
import { fakeAuth, ME, mockApi, renderWithProviders } from '../test/render.js';

const mocks = vi.hoisted(() => ({ auth: {} as ReturnType<typeof fakeAuth> }));
vi.mock('react-oidc-context', () => ({ useAuth: () => mocks.auth }));

const signedIn = () =>
  fakeAuth({ isAuthenticated: true, user: { access_token: 'tok-123', profile: { sub: 'kc-1' } } });

describe('AppLayout', () => {
  afterEach(() => vi.unstubAllGlobals());

  it("kullanıcı adını /me'den gösterir ve token'ı gönderir", async () => {
    mocks.auth = signedIn();
    const fetch = mockApi({ 'GET /api/me': [200, ME], 'GET /api/projects': [200, []] });
    renderWithProviders(<AppRoutes />);

    expect(await screen.findByText('Mehmet Düzenleyici')).toBeInTheDocument();
    const meCall = fetch.mock.calls.find(([url]) => url === '/api/me');
    expect(new Headers(meCall?.[1]?.headers).get('authorization')).toBe('Bearer tok-123');
  });

  it('/me başarısız olursa uyarı metni gösterir', async () => {
    mocks.auth = signedIn();
    mockApi({
      'GET /api/me': [500, { error: 'internal', message: 'x' }],
      'GET /api/projects': [200, []],
    });
    renderWithProviders(<AppRoutes />);
    expect(await screen.findByText('Kullanıcı bilgisi alınamadı')).toBeInTheDocument();
  });

  it('Çıkış yap düğmesi Keycloak çıkışını başlatır', async () => {
    mocks.auth = signedIn();
    mockApi({ 'GET /api/me': [200, ME], 'GET /api/projects': [200, []] });
    renderWithProviders(<AppRoutes />);
    await userEvent.click(screen.getByRole('button', { name: 'Çıkış yap' }));
    expect(mocks.auth.signoutRedirect).toHaveBeenCalledTimes(1);
  });

  it('bilinmeyen adreste bulunamadı sayfası gösterir', async () => {
    mocks.auth = signedIn();
    mockApi({ 'GET /api/me': [200, ME] });
    renderWithProviders(<AppRoutes />, { route: '/yok-boyle-bir-sayfa' });
    expect(screen.getByRole('heading', { name: 'Sayfa bulunamadı' })).toBeInTheDocument();
  });
});
