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
