import { ISSUE_PIN_COLORS, type IssueStatus } from '@cde/shared';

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

/** Pin renkleri ortak tabloda: dışa aktarılan PDF'teki pinlerle aynı (2.10d) */
export const issuePinColor = (status: IssueStatus) => ISSUE_PIN_COLORS[status];
