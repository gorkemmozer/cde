import { ISSUE_STATUS_LABELS, type Issue } from '@cde/shared';
import { Text } from '@mantine/core';
import { StatusDot } from '../../../components/apc/StatusDot.js';
import { ViewerCard } from '../../../components/apc/Viewer.js';
import { issueStatusColor } from './labels.js';

/** Görüntüleyicide bu dosyaya yerleştirilmiş Issue'lar; tıklanınca pine gider ve açar */
export function ViewerIssueList({
  issues,
  versionId,
  onPick,
  onClose,
}: {
  issues: readonly Issue[];
  versionId: string;
  onPick: (issue: Issue) => void;
  onClose: () => void;
}) {
  return (
    <ViewerCard title="Issues in this file" onClose={onClose}>
      {issues.length === 0 && (
        <Text size="sm" c="dimmed" p="xs">
          No issues are placed in this file.
        </Text>
      )}
      <ul className="apc-viewer-list">
        {issues.map((i) => (
          <li key={i.id}>
            <button type="button" data-testid={`file-issue-${i.number}`} onClick={() => onPick(i)}>
              <span className="apc-viewer-list-row">
                <span className="apc-num">#{i.number}</span>
                <span className="apc-grow">{i.title}</span>
                <StatusDot
                  color={issueStatusColor(i.status)}
                  label={ISSUE_STATUS_LABELS[i.status]}
                />
              </span>
              {i.placement && i.placement.versionId !== versionId && (
                <span className="apc-viewer-list-sub">Placed in v{i.placement.versionNumber}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </ViewerCard>
  );
}
