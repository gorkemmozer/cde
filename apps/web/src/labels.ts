import { FOLDER_LEVEL_LABELS, FOLDER_LEVELS, type DerivativeStatus } from '@cde/shared';

export const FOLDER_LEVEL_OPTIONS = FOLDER_LEVELS.map((value) => ({
  value,
  label: FOLDER_LEVEL_LABELS[value],
}));

/** Tarih gün/ay/yıl: `08/12/2026` (ADR 0031, İngiliz biçimi) */
export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** Takvim günü (`YYYY-MM-DD`, saat dilimsiz) → `08/12/2026` */
export const formatDay = (day: string) => day.split('-').reverse().join('/');

const sizeFormat = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });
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

/** Tarih ve saat: `08/12/2026 14:20` */
export const formatDateTime = (iso: string) =>
  new Date(iso)
    .toLocaleString('en-GB', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
    .replace(',', '');

export const DERIVATIVE_STATUS: Record<DerivativeStatus, { label: string; color: string }> = {
  pending: { label: 'Waiting to convert', color: 'gray' },
  processing: { label: 'Converting', color: 'blue' },
  ready: { label: 'Ready to view', color: 'green' },
  failed: { label: 'Conversion failed', color: 'red' },
};
