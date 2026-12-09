import {
  RFI_ACTION_LABELS,
  RFI_STATUS_LABELS,
  RFI_STATUSES,
  type Rfi,
  type RfiStatus,
} from '@cde/shared';

type Transition = Rfi['can']['transitions'][number];

const RETURN_TARGET_LABELS: Record<string, string> = {
  coordinator_answer: 'Send back to coordinator (answer)',
  coordinator_review: 'Send back to coordinator (review)',
};

/** Durum düğmesinin metni (aynı eylemin birden çok hedefi ayrı düğmedir) */
export function transitionLabel(t: Transition): string {
  if (t.target && RETURN_TARGET_LABELS[t.target]) return RETURN_TARGET_LABELS[t.target] ?? '';
  return RFI_ACTION_LABELS[t.action];
}

/** Durum noktası rengi: `status-*` token'ları (Issue durumlarıyla ortak palet) */
export const RFI_STATUS_TOKENS: Record<RfiStatus, string> = {
  draft: 'var(--status-draft)',
  submitted: 'var(--status-pending)',
  in_review: 'var(--status-in-review)',
  answered: 'var(--status-completed)',
  closed: 'var(--status-closed)',
  void: 'var(--status-void)',
};

/** Topun kimde olduğu / durumun sahibi, kısaca */
export function holderText(rfi: Pick<Rfi, 'status' | 'holder'>): string | null {
  if (rfi.status !== 'in_review' && rfi.status !== 'answered') return null;
  return rfi.holder === 'coordinator'
    ? 'with coordinator'
    : rfi.holder === 'reviewers'
      ? 'with reviewers'
      : rfi.holder === 'manager'
        ? 'with manager'
        : null;
}

const statusLabel = (s: unknown) =>
  RFI_STATUSES.includes(s as RfiStatus) ? RFI_STATUS_LABELS[s as RfiStatus] : String(s);

const FIELD_LABELS: Record<string, string> = {
  title: 'title',
  question: 'question',
  suggestedAnswer: 'suggested answer',
  managerId: 'manager',
  coordinatorId: 'coordinator',
  reviewers: 'reviewers',
  optionalReviewers: 'optional reviewers',
  watchers: 'watchers',
  dueDate: 'due date',
  locationId: 'location',
  locationDetail: 'location detail',
  costImpact: 'cost impact',
  scheduleImpact: 'schedule impact',
  priority: 'priority',
  discipline: 'discipline',
  category: 'category',
  externalId: 'external ID',
  typeId: 'type',
};

/** Etkinlik satırı metni (yapan kişinin adından sonra) */
export function rfiActivityText(
  kind: string,
  data: Record<string, unknown>,
  names: (id: string) => string,
): string {
  switch (kind) {
    case 'created':
      return 'created the RFI';
    case 'published':
      return 'submitted the RFI';
    case 'comment':
      return 'commented';
    case 'rfi_status': {
      const action = String(data.action ?? '');
      const label = (RFI_ACTION_LABELS as Record<string, string>)[action] ?? action;
      return `"${label}" · ${statusLabel(data.from)} → ${statusLabel(data.to)}`;
    }
    case 'rfi_response':
      return data.kind === 'coordinator' ? 'wrote the coordinator response' : 'responded';
    case 'rfi_skip':
      return `skipped reviewer ${names(String(data.reviewerId ?? ''))}`;
    case 'attachment':
      return `added an attachment: ${String(data.name ?? '')}`;
    case 'attachment.remove':
      return `removed an attachment: ${String(data.name ?? '')}`;
    case 'reference':
      return typeof data.name === 'string' ? `linked a file: ${data.name}` : 'linked a file';
    case 'reference.remove':
      return typeof data.name === 'string' ? `unlinked a file: ${data.name}` : 'unlinked a file';
    case 'rfi_fields': {
      const fields = Array.isArray(data.fields) ? (data.fields as string[]) : [];
      return `edited ${fields.map((f) => FIELD_LABELS[f] ?? f).join(', ')}`;
    }
    default:
      return kind;
  }
}
