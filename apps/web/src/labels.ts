import type { ProjectRole } from '@cde/shared';

export const ROLE_LABELS: Record<ProjectRole, string> = {
  admin: 'Yönetici',
  editor: 'Düzenleyici',
  viewer: 'Görüntüleyici',
};

export const ROLE_OPTIONS = (Object.keys(ROLE_LABELS) as ProjectRole[]).map((value) => ({
  value,
  label: ROLE_LABELS[value],
}));

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
