import { RFI_STATUS_LABELS, type Rfi, type RfiStatus } from '@cde/shared';
import { StatusDot } from '../../../components/apc/StatusDot.js';
import { holderText, RFI_STATUS_TOKENS } from './labels.js';

/** RFI durumu: renkli nokta + etiket; incelemede/cevaplandıda topun sahibi parantezde */
export function StatusBadge({ status, holder }: { status: RfiStatus; holder?: Rfi['holder'] }) {
  const extra = holder ? holderText({ status, holder }) : null;
  return (
    <StatusDot
      color={RFI_STATUS_TOKENS[status]}
      label={`${RFI_STATUS_LABELS[status]}${extra ? ` (${extra})` : ''}`}
    />
  );
}
