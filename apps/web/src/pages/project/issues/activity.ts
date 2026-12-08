import {
  ISSUE_PRIORITY_LABELS,
  ISSUE_STATUS_LABELS,
  type IssuePriority,
  type IssueStatus,
} from '@cde/shared';

const FIELD_LABELS: Record<string, string> = {
  title: 'the title',
  status: 'the status',
  type: 'the type',
  description: 'the description',
  priority: 'the priority',
  startDate: 'the start date',
  dueDate: 'the due date',
  location: 'the location',
  locationDetail: 'the location detail',
  assignee: 'the assignee',
  watchers: 'the watchers',
  placement: 'the placement',
  rootCause: 'the root cause',
};

const show = (field: string, v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—';
  if (field === 'status') return ISSUE_STATUS_LABELS[v as IssueStatus] ?? String(v);
  if (field === 'priority') return ISSUE_PRIORITY_LABELS[v as IssuePriority] ?? String(v);
  if (Array.isArray(v)) return v.length ? v.join(', ') : '—';
  if (typeof v === 'number') return v.toLocaleString('en-GB');
  return String(v);
};

/** Etkinlik satırının metni, kişi adından sonra (yorum gövdesi ayrıca gösterilir) */
export function activityText(kind: string, data: Record<string, unknown>): string {
  switch (kind) {
    case 'created':
      return 'created the issue';
    case 'published':
      return 'published the issue';
    case 'deleted':
      return data.reason ? `deleted the issue: ${String(data.reason)}` : 'deleted the issue';
    case 'restored':
      return 'restored the issue';
    case 'bcf_import':
      return 'imported the issue from a BCF file';
    case 'bcf_update':
      return 'updated the issue from a BCF file';
    case 'comment':
      return 'commented';
    case 'attachment':
      return `added an attachment: ${String(data.name ?? '')}`;
    case 'attachment.remove':
      return `removed an attachment: ${String(data.name ?? '')}`;
    case 'field': {
      const field = String(data.field ?? '');
      // Özel alan (2.6a): adı kayıtta
      const label =
        field === 'custom' ? `"${String(data.label ?? '')}"` : (FIELD_LABELS[field] ?? field);
      // Uzun ve kişi kimliği içeren alanlarda yalnızca değiştiği söylenir
      if (['description', 'assignee', 'watchers'].includes(field)) return `changed ${label}`;
      // Görünmeyen klasördeki dosyaya yerleşim: ad gösterilmez (sunucu süzer, 2.12 bulgu 3)
      if (field === 'placement' && data.hidden) return `changed ${label}`;
      return `changed ${label}: ${show(field, data.from)} → ${show(field, data.to)}`;
    }
    default:
      return 'updated the issue';
  }
}
