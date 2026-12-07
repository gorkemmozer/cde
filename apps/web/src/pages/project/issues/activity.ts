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
  location: 'konumu',
  locationDetail: 'konum ayrıntısını',
  assignee: 'atananı',
  watchers: 'izleyicileri',
  placement: 'yerleşimi',
  rootCause: 'kök nedeni',
};

const show = (field: string, v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—';
  if (field === 'status') return ISSUE_STATUS_LABELS[v as IssueStatus] ?? String(v);
  if (field === 'priority') return ISSUE_PRIORITY_LABELS[v as IssuePriority] ?? String(v);
  if (Array.isArray(v)) return v.length ? v.join(', ') : '—';
  if (typeof v === 'number') return v.toLocaleString('tr-TR');
  return String(v);
};

/** Etkinlik satırının Türkçe metni (yorum gövdesi ayrıca gösterilir) */
export function activityText(kind: string, data: Record<string, unknown>): string {
  switch (kind) {
    case 'created':
      return "Issue'yu oluşturdu";
    case 'published':
      return 'yayımladı';
    case 'deleted':
      return data.reason ? `sildi: ${String(data.reason)}` : 'sildi';
    case 'restored':
      return 'geri yükledi';
    case 'bcf_import':
      return 'BCF dosyasından içe aktardı';
    case 'bcf_update':
      return 'BCF dosyasıyla güncelledi';
    case 'comment':
      return 'yorum yazdı';
    case 'attachment':
      return `ek ekledi: ${String(data.name ?? '')}`;
    case 'attachment.remove':
      return `eki kaldırdı: ${String(data.name ?? '')}`;
    case 'field': {
      const field = String(data.field ?? '');
      // Özel alan (2.6a): adı kayıtta
      const label =
        field === 'custom'
          ? `"${String(data.label ?? '')}" alanını`
          : (FIELD_LABELS[field] ?? field);
      // Uzun ve kişi kimliği içeren alanlarda yalnızca değiştiği söylenir
      if (['description', 'assignee', 'watchers'].includes(field)) return `${label} değiştirdi`;
      // Görünmeyen klasördeki dosyaya yerleşim: ad gösterilmez (sunucu süzer, 2.12 bulgu 3)
      if (field === 'placement' && data.hidden) return `${label} değiştirdi`;
      return `${label} değiştirdi: ${show(field, data.from)} → ${show(field, data.to)}`;
    }
    default:
      return 'güncelledi';
  }
}
