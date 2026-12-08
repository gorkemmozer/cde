import {
  RFI_ACTION_LABELS,
  RFI_STATUS_LABELS,
  RFI_STATUSES,
  type Rfi,
  type RfiStatus,
} from '@cde/shared';

type Transition = Rfi['can']['transitions'][number];

const RETURN_TARGET_LABELS: Record<string, string> = {
  coordinator_answer: 'Koordinatöre geri gönder (yanıt)',
  coordinator_review: 'Koordinatöre geri gönder (inceleme)',
};

/** Durum düğmesinin metni (aynı eylemin birden çok hedefi ayrı düğmedir) */
export function transitionLabel(t: Transition): string {
  if (t.target && RETURN_TARGET_LABELS[t.target]) return RETURN_TARGET_LABELS[t.target] ?? '';
  return RFI_ACTION_LABELS[t.action];
}

/** Topun kimde olduğu / durumun sahibi, kısaca */
export function holderText(rfi: Pick<Rfi, 'status' | 'holder'>): string | null {
  if (rfi.status !== 'in_review' && rfi.status !== 'answered') return null;
  return rfi.holder === 'coordinator'
    ? 'koordinatörde'
    : rfi.holder === 'reviewers'
      ? 'inceleyenlerde'
      : rfi.holder === 'manager'
        ? 'yöneticide'
        : null;
}

const statusLabel = (s: unknown) =>
  RFI_STATUSES.includes(s as RfiStatus) ? RFI_STATUS_LABELS[s as RfiStatus] : String(s);

const FIELD_LABELS: Record<string, string> = {
  title: 'başlık',
  question: 'soru',
  suggestedAnswer: 'önerilen yanıt',
  managerId: 'yönetici',
  coordinatorId: 'koordinatör',
  reviewers: 'inceleyenler',
  optionalReviewers: 'isteğe bağlı inceleyenler',
  watchers: 'izleyiciler',
  dueDate: 'termin',
  locationId: 'konum',
  locationDetail: 'konum ayrıntısı',
  costImpact: 'maliyet etkisi',
  scheduleImpact: 'süre etkisi',
  priority: 'öncelik',
  discipline: 'disiplin',
  category: 'kategori',
  externalId: 'dış numara',
  typeId: 'tip',
};

/** Etkinlik satırı metni (yapan kişinin adından sonra) */
export function rfiActivityText(
  kind: string,
  data: Record<string, unknown>,
  names: (id: string) => string,
): string {
  switch (kind) {
    case 'created':
      return 'oluşturdu';
    case 'published':
      return 'gönderdi';
    case 'comment':
      return 'yorum yazdı';
    case 'rfi_status': {
      const action = String(data.action ?? '');
      const label = (RFI_ACTION_LABELS as Record<string, string>)[action] ?? action;
      return `"${label}" · ${statusLabel(data.from)} → ${statusLabel(data.to)}`;
    }
    case 'rfi_response':
      return data.kind === 'coordinator' ? 'koordinatör yanıtı yazdı' : 'yanıt yazdı';
    case 'rfi_skip':
      return `${names(String(data.reviewerId ?? ''))} adlı inceleyeni atladı`;
    case 'attachment':
      return `ek ekledi: ${String(data.name ?? '')}`;
    case 'attachment.remove':
      return `eki kaldırdı: ${String(data.name ?? '')}`;
    case 'reference':
      return typeof data.name === 'string' ? `dosya bağladı: ${data.name}` : 'bir dosya bağladı';
    case 'reference.remove':
      return typeof data.name === 'string'
        ? `dosya bağını kaldırdı: ${data.name}`
        : 'bir dosya bağını kaldırdı';
    case 'rfi_fields': {
      const fields = Array.isArray(data.fields) ? (data.fields as string[]) : [];
      return `düzenledi: ${fields.map((f) => FIELD_LABELS[f] ?? f).join(', ')}`;
    }
    default:
      return kind;
  }
}
