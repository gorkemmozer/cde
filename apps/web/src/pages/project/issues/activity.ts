import {
  ISSUE_PRIORITY_LABELS,
  ISSUE_STATUS_LABELS,
  type IssuePriority,
  type IssueStatus,
} from '@cde/shared';

const FIELD_LABELS: Record<string, string> = {
  title: 'başlığı',
  status: 'durumu',
  type: 'tipi',
  description: 'açıklamayı',
  priority: 'önceliği',
  startDate: 'başlangıç tarihini',
  dueDate: 'termini',
  locationDetail: 'konum ayrıntısını',
  assignee: 'atananı',
  watchers: 'izleyicileri',
  placement: 'yerleşimi',
};

const show = (field: string, v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—';
  if (field === 'status') return ISSUE_STATUS_LABELS[v as IssueStatus] ?? String(v);
  if (field === 'priority') return ISSUE_PRIORITY_LABELS[v as IssuePriority] ?? String(v);
  return String(v);
};

/** Etkinlik satırının Türkçe metni (yorum gövdesi ayrıca gösterilir) */
export function activityText(kind: string, data: Record<string, unknown>): string {
  switch (kind) {
    case 'created':
      return "Issue'yu oluşturdu";
    case 'published':
      return 'yayımladı';
    case 'comment':
      return 'yorum yazdı';
    case 'attachment':
      return `ek ekledi: ${String(data.name ?? '')}`;
    case 'attachment.remove':
      return `eki kaldırdı: ${String(data.name ?? '')}`;
    case 'field': {
      const field = String(data.field ?? '');
      const label = FIELD_LABELS[field] ?? field;
      // Uzun ve kişi kimliği içeren alanlarda yalnızca değiştiği söylenir
      if (['description', 'assignee', 'watchers'].includes(field)) return `${label} değiştirdi`;
      return `${label} değiştirdi: ${show(field, data.from)} → ${show(field, data.to)}`;
    }
    default:
      return 'güncelledi';
  }
}
