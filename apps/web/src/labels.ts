import { FOLDER_LEVEL_LABELS, FOLDER_LEVELS, type DerivativeStatus } from '@cde/shared';

export const FOLDER_LEVEL_OPTIONS = FOLDER_LEVELS.map((value) => ({
  value,
  label: FOLDER_LEVEL_LABELS[value],
}));

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });

const sizeFormat = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${sizeFormat.format(v)} ${units[u]}`;
}

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

export const DERIVATIVE_STATUS: Record<DerivativeStatus, { label: string; color: string }> = {
  pending: { label: 'Dönüştürme bekliyor', color: 'gray' },
  processing: { label: 'Dönüştürülüyor', color: 'blue' },
  ready: { label: 'Görüntülemeye hazır', color: 'green' },
  failed: { label: 'Dönüştürme hatası', color: 'red' },
};
