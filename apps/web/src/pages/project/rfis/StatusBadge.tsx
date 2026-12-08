import { RFI_STATUS_COLORS, RFI_STATUS_LABELS, type Rfi, type RfiStatus } from '@cde/shared';
import { Badge } from '@mantine/core';
import { holderText } from './labels.js';

export function StatusBadge({ status, holder }: { status: RfiStatus; holder?: Rfi['holder'] }) {
  const extra = holder ? holderText({ status, holder }) : null;
  return (
    <Badge color={RFI_STATUS_COLORS[status]} variant="light" tt="none">
      {RFI_STATUS_LABELS[status]}
      {extra ? ` (${extra})` : ''}
    </Badge>
  );
}
