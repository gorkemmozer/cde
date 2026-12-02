import type { IssueStatus } from '@cde/shared';

export const ISSUE_STATUS_COLORS: Record<IssueStatus, string> = {
  draft: 'gray',
  open: 'blue',
  pending: 'yellow',
  in_progress: 'cyan',
  completed: 'teal',
  in_review: 'violet',
  not_approved: 'red',
  disputed: 'orange',
  closed: 'green',
};

/** Pin renkleri (görüntüleyicilerde DOM'da tema dışında çizilir) */
const HEX: Record<string, string> = {
  gray: '#868e96',
  blue: '#228be6',
  yellow: '#f59f00',
  cyan: '#15aabf',
  teal: '#12b886',
  violet: '#7950f2',
  red: '#fa5252',
  orange: '#fd7e14',
  green: '#40c057',
};
export const issuePinColor = (status: IssueStatus) => HEX[ISSUE_STATUS_COLORS[status]] ?? '#228be6';
