// Yetki bazlı görünürlük (ADR 0010): düğmeler yalnızca yetkisi olana görünür.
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
  type: null,
  address: { line: null, city: null, region: null, postalCode: null, country: null },
  timeZone: 'Europe/Istanbul',
  startDate: null,
  endDate: null,
  imageUpdatedAt: null,
  emailNotifications: true,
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
  attributes: [],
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

  it('"Yetkiler" yalnızca "Yönet" seviyesinde; panel devralınanı gösterir, düşük seviye seçilemez', async () => {
    mockApi(atRoot(false, [200, root('edit')]));
    const { unmount } = renderWithProviders(<AppRoutes />, { route: `/projects/${P}` });
    expect(await screen.findByRole('button', { name: 'Yeni klasör' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yetkiler' })).not.toBeInTheDocument();
    unmount();

    mockApi({
      ...atRoot(false, [200, root('manage')]),
      [`GET /api/folders/${ROOT}/permissions`]: [
        200,
        {
          folder: { id: ROOT, name: 'Proje Dosyaları' },
          rows: [
            {
              principalType: 'company',
              principalId: COMPANY,
              name: 'Yapı Çelik A.Ş.',
              level: 'upload',
              ownLevel: null,
              inheritedLevel: 'upload',
              inheritedFrom: { id: SUB, name: 'Statik' },
            },
          ],
        },
      ],
      [`GET /api/projects/${P}/members`]: [200, members],
      'GET /api/companies': [200, []],
      'GET /api/roles': [200, []],
    });
    renderWithProviders(<AppRoutes />, { route: `/projects/${P}` });
    await userEvent.click(await screen.findByRole('button', { name: 'Yetkiler' }));
    const row = await screen.findByTestId('permission-Yapı Çelik A.Ş.');
    expect(row).toHaveTextContent('Devralındı: Statik (Oluştur + Yükle)');
    // Kendi girdisi yok: kaldırılamaz
    expect(screen.queryByRole('button', { name: 'Yapı Çelik A.Ş. yetkisini kaldır' })).toBeNull();
    // Mantine tüm Select'lerin seçeneklerini DOM'da tutar: bu kutunun listesine bakılır
    const select = screen.getByRole('combobox', { name: 'Yapı Çelik A.Ş. yetkisi' });
    await userEvent.click(select);
    const listbox = document.getElementById(select.getAttribute('aria-controls') ?? '');
    const options = within(listbox as HTMLElement)
      .getAllByRole('option', { hidden: true })
      .map((o) => o.textContent);
    expect(options).toEqual(['Oluştur + Yükle', 'Düzenle', 'Yönet']);
  });

  it('"Permission report" yalnızca proje yöneticisine görünür', async () => {
    mockApi(atRoot(false, [200, root('manage')]));
    const { unmount } = renderWithProviders(<AppRoutes />, { route: `/projects/${P}` });
    expect(await screen.findByRole('link', { name: 'People' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Permission report' })).not.toBeInTheDocument();
    unmount();

    mockApi({
      ...atRoot(true, [200, root('manage')]),
      [`GET /api/projects/${P}/permission-report`]: [
        200,
        {
          folders: [
            { id: ROOT, name: 'Proje Dosyaları', depth: 0 },
            { id: SUB, name: 'Statik', depth: 1 },
          ],
          members: [{ userId: ME.id, name: 'Mehmet', isAdmin: false, company: 'Yapı Çelik A.Ş.' }],
          levels: [['none'], ['edit']],
        },
      ],
    });
    renderWithProviders(<AppRoutes />, { route: `/projects/${P}/permissions` });
    expect(await screen.findByRole('link', { name: 'Permission report' })).toBeInTheDocument();
    expect(await screen.findByTestId('report-Statik')).toHaveTextContent('Düzenle');
    expect(screen.getByTestId('report-Proje Dosyaları')).toHaveTextContent('—');
  });

  it('dosya menüsü seviyeye, sahipliğe ve kilide göre işlem gösterir (ADR 0011)', async () => {
    const OTHER = '0193a5b0-0000-7000-8000-000000000099';
    const doc = (name: string, createdById: string, lock: unknown = null) => ({
      id: name === 'benim.pdf' ? SUB : COMPANY,
      folderId: ROOT,
      name,
      createdById,
      lock,
      versionCount: 1,
      latestVersion: {
        id: '0193a5b0-0000-7000-8000-0000000000e1',
        number: 1,
        sizeBytes: 10,
        contentType: 'application/pdf',
        uploadedBy: { id: createdById, name: 'X' },
        createdAt: '2026-11-30T10:00:00.000Z',
        derivatives: [],
        restoredFromNumber: null,
      },
      attributes: {},
    });
    mockApi(
      atRoot(false, [
        200,
        {
          ...root('upload'),
          documents: [
            doc('benim.pdf', ME.id),
            doc('onun.pdf', OTHER, {
              by: { id: OTHER, name: 'Veli' },
              at: '2026-11-30T10:00:00.000Z',
            }),
          ],
        },
      ]),
    );
    renderWithProviders(<AppRoutes />, { route: `/projects/${P}` });
    // Açılan menünün kendi listesi (kapanan menü geçiş sırasında DOM'da kalır)
    const items = async (name: string) => {
      const button = await screen.findByRole('button', { name: `${name} işlemleri` });
      await userEvent.click(button);
      const dropdown = await waitFor(() => {
        const el = document.getElementById(button.getAttribute('aria-controls') ?? '');
        if (!el) throw new Error('menü açılmadı');
        return el;
      });
      const list = within(dropdown)
        .getAllByRole('menuitem', { hidden: true })
        .map((m) => m.textContent);
      await userEvent.keyboard('{Escape}');
      return list;
    };
    expect(await items('benim.pdf')).toEqual(['Ayrıntılar', 'Yeniden adlandır', 'Kopyala', 'Sil']);
    expect(await items('onun.pdf')).toEqual(['Ayrıntılar', 'Kopyala']);
    expect(screen.getByLabelText('Kilitli: Veli')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Silinenler' })).toBeInTheDocument();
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
