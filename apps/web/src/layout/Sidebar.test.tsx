import type { Project } from '@cde/shared';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../routes.js';
import { fakeAuth, ME, mockApi, renderWithProviders } from '../test/render.js';
import { projectInitials, projectNav } from './Sidebar.js';

const mocks = vi.hoisted(() => ({ auth: {} as ReturnType<typeof fakeAuth> }));
vi.mock('react-oidc-context', () => ({ useAuth: () => mocks.auth }));

const P = '0193a5b0-0000-7000-8000-0000000000a1';
const project = (isAdmin: boolean): Project => ({
  id: P,
  name: 'Gölköy Konutları',
  code: 'BGK-24',
  description: null,
  rootFolderId: '0193a5b0-0000-7000-8000-0000000000b1',
  isAdmin,
  createdAt: '2026-11-30T10:00:00.000Z',
  type: null,
  address: { line: null, city: null, region: null, postalCode: null, country: null },
  timeZone: 'Europe/Istanbul',
  startDate: null,
  endDate: null,
  imageUpdatedAt: null,
  emailNotifications: true,
});

describe('kenar çubuğu modülleri', () => {
  it('araç ve proje yetkisine göre', () => {
    const labels = (n: ReturnType<typeof projectNav>) =>
      [...n.main, ...n.project, ...n.footer].map((i) => i.label);
    expect(labels(projectNav(project(false), { issues: 'none', rfis: 'creator' }))).toEqual([
      'Files',
      'RFIs',
      'People',
    ]);
    expect(labels(projectNav(project(true), { issues: 'admin', rfis: 'admin' }))).toEqual([
      'Files',
      'Issues',
      'RFIs',
      'People',
      'Permission report',
      'Activity log',
      'Project settings',
    ]);
  });
  it('proje karosu kodun ilk parçası (Türkçe büyük harf)', () => {
    expect(projectInitials('BGK-24')).toBe('BGK');
    expect(projectInitials('izmir_2')).toBe('İZM');
  });
});

describe('kenar çubuğu', () => {
  beforeEach(() => {
    mocks.auth = fakeAuth({
      isAuthenticated: true,
      user: { access_token: 't', profile: { sub: 'kc-1' } },
    });
    localStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  const render = () => {
    mockApi({
      'GET /api/me': [200, ME],
      'GET /api/projects': [200, [project(false)]],
      [`GET /api/projects/${P}`]: [200, project(false)],
      [`GET /api/projects/${P}/tools/me`]: [200, { issues: 'none', rfis: 'none' }],
    });
    renderWithProviders(<AppRoutes />, { route: `/projects/${P}/members` });
  };

  it('daraltılır ve tercih saklanır; etkin modül aria-current', async () => {
    render();
    const people = await screen.findByRole('link', { name: 'People' });
    expect(people).toHaveAttribute('aria-current', 'page');
    expect(screen.getByTestId('project-card')).toHaveTextContent('BGK-24');
    await userEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
    expect(localStorage.getItem('apc.sidebar.collapsed')).toBe('1');
    // Daraltılmışta adlar erişilebilir ad olarak kalır
    expect(screen.getByRole('link', { name: 'Files' })).toBeInTheDocument();
  });

  it('Ctrl K komut paletini açar; Enter seçili sonuca (proje araması) gider', async () => {
    render();
    await screen.findByRole('link', { name: 'People' });
    await userEvent.keyboard('{Control>}k{/Control}');
    const input = await screen.findByRole('combobox', { name: 'Search or jump to' });
    await userEvent.type(input, 'çelik');
    // Hiçbir kayıt eşleşmese de proje içi dosya aramasına gitme seçeneği kalır
    expect(
      await screen.findByRole('option', { name: 'Search all files for “çelik”' }),
    ).toBeInTheDocument();
    await userEvent.keyboard('{Enter}');
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Search or jump to' })).not.toBeInTheDocument(),
    );
  });
});
