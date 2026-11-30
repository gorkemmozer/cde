import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeAuth, renderWithProviders } from '../test/render.js';
import { RequireAuth } from './RequireAuth.js';

const mocks = vi.hoisted(() => ({ auth: {} as ReturnType<typeof fakeAuth>, hasAuthParams: false }));
vi.mock('react-oidc-context', () => ({
  useAuth: () => mocks.auth,
  hasAuthParams: () => mocks.hasAuthParams,
}));

const protectedContent = <p>gizli içerik</p>;

describe('RequireAuth', () => {
  beforeEach(() => {
    mocks.hasAuthParams = false;
  });

  it('oturum yoksa içeriği göstermez ve Keycloak’a bir kez yönlendirir', () => {
    mocks.auth = fakeAuth();
    const { rerender } = renderWithProviders(<RequireAuth>{protectedContent}</RequireAuth>);
    rerender(<RequireAuth>{protectedContent}</RequireAuth>);
    expect(screen.queryByText('gizli içerik')).not.toBeInTheDocument();
    expect(mocks.auth.signinRedirect).toHaveBeenCalledTimes(1);
  });

  it('girişten dönüşte (?code=) tekrar yönlendirmez', () => {
    mocks.hasAuthParams = true;
    mocks.auth = fakeAuth();
    renderWithProviders(<RequireAuth>{protectedContent}</RequireAuth>);
    expect(mocks.auth.signinRedirect).not.toHaveBeenCalled();
  });

  it('oturum varsa içeriği gösterir', () => {
    mocks.auth = fakeAuth({ isAuthenticated: true });
    renderWithProviders(<RequireAuth>{protectedContent}</RequireAuth>);
    expect(screen.getByText('gizli içerik')).toBeInTheDocument();
    expect(mocks.auth.signinRedirect).not.toHaveBeenCalled();
  });

  it('hata olursa otomatik yönlendirmez, tekrar dene düğmesi gösterir', async () => {
    mocks.auth = fakeAuth({ error: new Error('ağ hatası') });
    renderWithProviders(<RequireAuth>{protectedContent}</RequireAuth>);
    expect(screen.getByText(/Oturum açılamadı: ağ hatası/)).toBeInTheDocument();
    expect(mocks.auth.signinRedirect).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(mocks.auth.signinRedirect).toHaveBeenCalledTimes(1);
  });
});
