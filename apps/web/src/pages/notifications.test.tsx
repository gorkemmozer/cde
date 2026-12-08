// Bildirim zili ve araç yetkileri ekranı (ADR 0013, dilim 2.2)
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../routes.js';
import { fakeAuth, ME, mockApi, renderWithProviders } from '../test/render.js';

vi.mock('react-oidc-context', () => ({
  useAuth: () =>
    fakeAuth({ isAuthenticated: true, user: { access_token: 't', profile: { sub: 's' } } }),
}));

const P = '0193a5b0-0000-7000-8000-0000000000a1';
const ROOT = '0193a5b0-0000-7000-8000-0000000000b1';
const project = (isAdmin: boolean) => ({
  id: P,
  name: 'Bulgari Bar',
  code: 'BLG-01',
  description: null,
  rootFolderId: ROOT,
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
const note = (id: string, read: boolean) => ({
  id,
  projectId: P,
  recordId: null,
  kind: 'record.assigned',
  data: {
    tool: 'issues',
    number: 12,
    title: 'Sızıntı',
    projectName: 'Bulgari Bar',
    actorName: 'Ali Veli',
  },
  createdAt: '2026-11-30T10:00:00.000Z',
  readAt: read ? '2026-11-30T11:00:00.000Z' : null,
});

describe('bildirim zili', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('okunmamış sayısını ve bildirim metnini gösterir; tümünü okundu sayar', async () => {
    const fetch = mockApi({
      'GET /api/me': [200, ME],
      'GET /api/projects': [200, []],
      'GET /api/notifications': [
        200,
        {
          unread: 1,
          items: [
            note('0193a5b0-0000-7000-8000-0000000000c1', false),
            note('0193a5b0-0000-7000-8000-0000000000c2', true),
          ],
        },
      ],
      'GET /api/me/notification-settings': [
        200,
        { issues: 'immediate', files: 'daily', digestHour: 8 },
      ],
      'POST /api/notifications/read-all': [204, null],
    });
    renderWithProviders(<AppRoutes />);
    const bell = await screen.findByRole('button', { name: 'Notifications (1 unread)' });
    await userEvent.click(bell);
    const items = await screen.findAllByTestId('notification');
    expect(items[0]).toHaveTextContent('Ali Veli – Issue #12 "Sızıntı" size atandı');
    expect(items.map((i) => i.dataset.unread)).toEqual(['true', 'false']);
    expect(screen.getByText('Email settings')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Mark all as read'));
    await waitFor(() =>
      expect(
        fetch.mock.calls.some(
          ([url, init]) => url === '/api/notifications/read-all' && init?.method === 'POST',
        ),
      ).toBe(true),
    );
  });
});

describe('araç yetkileri ekranı', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('"Project settings" yalnızca proje yöneticisine görünür', async () => {
    mockApi({
      'GET /api/me': [200, ME],
      [`GET /api/projects/${P}`]: [200, project(false)],
      [`GET /api/folders/${ROOT}`]: [404, { error: 'not_found', message: 'Klasör bulunamadı' }],
    });
    renderWithProviders(<AppRoutes />, { route: `/projects/${P}` });
    expect(await screen.findByRole('link', { name: 'People' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Project settings' })).not.toBeInTheDocument();
  });

  it('girdiler listelenir; seviyeler "Erişim yok" ve "Yönetici" içermez', async () => {
    mockApi({
      'GET /api/me': [200, ME],
      [`GET /api/projects/${P}`]: [200, project(true)],
      [`GET /api/projects/${P}/tools/issues/permissions`]: [
        200,
        {
          tool: 'issues',
          rows: [
            {
              principalType: 'company',
              principalId: '0193a5b0-0000-7000-8000-0000000000d1',
              name: 'Yapı Çelik',
              level: 'full',
              issueTypes: null,
            },
          ],
        },
      ],
      [`GET /api/projects/${P}/tools/rfis/permissions`]: [200, { tool: 'rfis', rows: [] }],
      [`GET /api/projects/${P}/members`]: [200, []],
      [`GET /api/projects/${P}/locations`]: [200, { items: [], canManage: true }],
      'GET /api/companies': [200, []],
      'GET /api/roles': [200, []],
    });
    renderWithProviders(<AppRoutes />, { route: `/projects/${P}/settings` });
    // Ayarlar sayfası birçok bölüm çiziyor; yavaş CI çalıştırıcısında 1 sn yetmiyor
    const row = await screen.findByTestId('tool-permission-Yapı Çelik', {}, { timeout: 5000 });
    expect(row).toHaveTextContent('Tüm görünürlük');
    expect(row).toHaveTextContent('Tüm tipler');
    const select = within(
      screen.getByRole('region', { name: 'Sorunlar (Issues) yetkileri' }),
    ).getByRole('combobox', { name: 'Araç yetkisi seviyesi' });
    await userEvent.click(select);
    const listbox = document.getElementById(select.getAttribute('aria-controls') ?? '');
    const options = within(listbox as HTMLElement)
      .getAllByRole('option', { hidden: true })
      .map((o) => o.textContent);
    expect(options).toEqual([
      'Görüntüle, düzenle, ata (kendi şirketi)',
      'Görüntüle ve düzenle (kendi şirketi), herkese ata',
      'Tüm görünürlük',
      'Sorunları yönet',
    ]);
  });
});
