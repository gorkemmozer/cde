import {
  ISSUE_PRIORITY_LABELS,
  ISSUE_STATUS_LABELS,
  toolAtLeast,
  type BulkIssueResult,
  type Issue,
  type IssueListQuery,
  type IssueSortField,
  type Project,
} from '@cde/shared';
import {
  Alert,
  Button,
  Checkbox,
  Group,
  Modal,
  Skeleton,
  Stack,
  Text,
  Textarea,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router';
import { useIssueBulk, useIssueConfig, useIssues } from '../../../api/hooks.js';
import { BulkBar } from '../../../components/apc/BulkBar.js';
import { EmptyState } from '../../../components/apc/EmptyState.js';
import { FilterChips } from '../../../components/apc/FilterChips.js';
import { PageHeader } from '../../../components/apc/PageHeader.js';
import { Segmented } from '../../../components/apc/Segmented.js';
import { StatusDot } from '../../../components/apc/StatusDot.js';
import { ErrorAlert } from '../../../components/ErrorAlert.js';
import { Icon } from '../../../components/Icon.js';
import { formatDay } from '../../../labels.js';
import { CreateIssueModal } from './CreateIssueModal.js';
import { IssueInspector } from './IssueInspector.js';
import {
  clearFilters,
  ExportModal,
  FilterPanel,
  issueChips,
  issueCount,
  removeChip,
  SavedFilters,
  toggleQuick,
  useFilterNames,
  withValue,
  type Filters,
} from './IssueFilters.js';
import { issueStatusColor } from './labels.js';

const COLUMNS: { label: string; sort?: IssueSortField }[] = [
  { label: 'Issue', sort: 'number' },
  { label: 'Title', sort: 'title' },
  { label: 'Status', sort: 'status' },
  { label: 'Type' },
  { label: 'Priority', sort: 'priority' },
  { label: 'Assigned to' },
  { label: 'Due date', sort: 'dueDate' },
  { label: 'Created by' },
];

/**
 * Issues listesi (2.3b, 2.6c; görünüm U2b): sayfa başlığı ve görünümler (etkin/silinenler),
 * arama, süzgeç çipleri (hızlı, panel, kayıtlı), sıralanabilir liste, seçimle toplu silme/geri
 * yükleme ve dışa aktarma; seçilen Issue inspector'da (`/issues/:issueId`).
 */
export function IssuesPage() {
  const project = useOutletContext<Project>();
  const { issueId = null } = useParams();
  const navigate = useNavigate();
  const [filters, setFilters] = useState<Filters>({});
  const [deleted, setDeleted] = useState(false);
  const [panel, setPanel] = useState(false);
  const [creating, setCreating] = useState(false);
  const [exporting, setExporting] = useState<'all' | 'selected' | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reason, setReason] = useState('');
  const [result, setResult] = useState<{ action: string; r: BulkIssueResult } | null>(null);
  const query = { ...filters, ...(deleted && { deleted: 'true' }) } as IssueListQuery;
  const issues = useIssues(project.id, query);
  const config = useIssueConfig(project.id);
  const bulk = useIssueBulk(project.id);
  const names = useFilterNames(project.id);
  const today = new Date().toISOString().slice(0, 10);
  const items = issues.data?.items ?? [];
  const level = issues.data?.myLevel ?? 'none';
  const canCreate = toolAtLeast('issues', level, 'company');
  // Tipe göre görünürlük (2.6b): hiçbir tip görünmüyorsa Issue açılamaz
  const visible = config.data?.visibleTypeIds ?? null;
  const noTypes = visible !== null && visible.length === 0;
  const base = `/projects/${project.id}/issues`;

  const change = (f: Filters) => {
    setFilters(f);
    setSelected([]);
  };
  const sortBy = (field: IssueSortField) => {
    const dir =
      filters.sort === field
        ? filters.dir === 'asc'
          ? 'desc'
          : 'asc'
        : field === 'number'
          ? 'desc'
          : 'asc';
    setFilters(withValue(withValue(filters, 'sort', field), 'dir', dir));
  };
  const shown = selected.filter((id) => items.some((i) => i.id === id));
  const allChecked = items.length > 0 && shown.length === items.length;
  const toggle = (id: string, on: boolean) =>
    setSelected((s) => (on ? [...s, id] : s.filter((x) => x !== id)));
  const runBulk = (action: 'remove' | 'restore') =>
    bulk[action].mutate(
      { ids: shown, ...(action === 'remove' && reason.trim() && { reason: reason.trim() }) },
      {
        onSuccess: (r) => {
          setResult({ action: action === 'remove' ? 'deleted' : 'restored', r });
          setSelected([]);
          setConfirmDelete(false);
        },
      },
    );
  const numberOf = (id: string) => items.find((i) => i.id === id)?.number;
  const filtered = issueChips(filters, names).some((c) => c.value ?? c.on);

  return (
    <div className="apc-page">
      <PageHeader
        title="Issues"
        meta={issues.data ? issueCount(items.length, deleted ? 'deleted' : '') : undefined}
        actions={
          <>
            <Button
              variant="default"
              leftSection={<Icon name="download" size={16} />}
              disabled={items.length === 0}
              onClick={() => setExporting('all')}
            >
              Export
            </Button>
            {canCreate && (
              <Tooltip
                label="You can't see any issue type; ask an admin to make one visible to you"
                disabled={!noTypes}
              >
                <Button
                  leftSection={<Icon name="plus" size={16} />}
                  disabled={noTypes}
                  onClick={() => setCreating(true)}
                >
                  Create issue
                </Button>
              </Tooltip>
            )}
          </>
        }
        views={
          canCreate ? (
            <Segmented
              label="Issue views"
              value={deleted ? 'deleted' : 'active'}
              onChange={(v) => {
                setDeleted(v === 'deleted');
                setSelected([]);
              }}
              options={[
                { value: 'active', label: 'All issues' },
                { value: 'deleted', label: 'Deleted' },
              ]}
            />
          ) : undefined
        }
        filters={
          <TextInput
            aria-label="Search issues"
            placeholder="Search title or number"
            leftSection={<Icon name="search" size={14} />}
            size="xs"
            value={filters.q ?? ''}
            onChange={(e) => {
              const value = e.currentTarget.value;
              change(withValue(filters, 'q', value.trim() ? value : null));
            }}
            w={220}
          />
        }
      />
      <div className="apc-page-filters">
        <FilterChips
          chips={issueChips(filters, names)}
          onOpen={(id) => {
            const quick = id ? toggleQuick(filters, id) : null;
            if (quick) change(quick);
            else setPanel(true);
          }}
          onRemove={(id) => change(removeChip(filters, id))}
          onClear={() => change(clearFilters(filters))}
        />
        <SavedFilters
          projectId={project.id}
          filters={filters}
          canShare={toolAtLeast('issues', level, 'manage')}
          onApply={change}
        />
      </div>

      <div className="apc-page-notices">
        {result && (
          <Alert
            color={result.r.failed.length ? 'orange' : 'green'}
            withCloseButton
            onClose={() => setResult(null)}
            data-testid="bulk-result"
          >
            {issueCount(result.r.done.length, result.action)}.
            {result.r.failed.map((f) => (
              <Text key={f.id} size="sm">
                {numberOf(f.id) ? `#${numberOf(f.id)}` : 'Issue'}: {f.message}
              </Text>
            ))}
          </Alert>
        )}
        <ErrorAlert error={issues.error ?? bulk.restore.error} />
      </div>

      <div className="apc-page-body">
        <div className="apc-page-main">
          {issues.isPending && <Skeleton h={160} m="lg" />}
          {issues.data && items.length === 0 && (
            <EmptyState
              icon="issue"
              title={
                level === 'none'
                  ? 'No issues for you here'
                  : deleted
                    ? 'No deleted issues'
                    : filtered || filters.q
                      ? 'No issues match these filters'
                      : 'No issues yet'
              }
              action={
                filtered && (
                  <Button variant="default" onClick={() => change(clearFilters(filters))}>
                    Clear filters
                  </Button>
                )
              }
            >
              {level === 'none'
                ? "You don't have access to the Issues tool; only issues assigned to you or that you watch are listed."
                : !deleted && !filtered && canCreate
                  ? 'Create an issue to track a problem on site or in a drawing.'
                  : null}
            </EmptyState>
          )}
          {items.length > 0 && (
            <table className="apc-list" aria-label="Issues">
              <thead>
                <tr>
                  <th className="apc-list-check">
                    <Checkbox
                      size="xs"
                      aria-label="Select all issues"
                      checked={allChecked}
                      indeterminate={shown.length > 0 && !allChecked}
                      onChange={(e) =>
                        setSelected(e.currentTarget.checked ? items.map((i) => i.id) : [])
                      }
                    />
                  </th>
                  {COLUMNS.map((c) => {
                    const active = c.sort && (filters.sort ?? 'number') === c.sort;
                    const dir = filters.sort ? (filters.dir ?? 'asc') : 'desc';
                    return (
                      <th
                        key={c.label}
                        aria-sort={
                          active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined
                        }
                      >
                        {c.sort ? (
                          <button
                            type="button"
                            className="apc-sort"
                            aria-label={`Sort by ${c.label.toLowerCase()}`}
                            onClick={() => c.sort && sortBy(c.sort)}
                          >
                            {c.label}
                            {active && (
                              <span
                                className="apc-list-sort"
                                aria-hidden
                                style={dir === 'asc' ? { transform: 'scaleY(-1)' } : undefined}
                              >
                                <Icon name="sort" size={12} />
                              </span>
                            )}
                          </button>
                        ) : (
                          c.label
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <IssueRow
                    key={i.id}
                    issue={i}
                    today={today}
                    active={i.id === issueId}
                    checked={shown.includes(i.id)}
                    onCheck={(on) => toggle(i.id, on)}
                    onOpen={() => void navigate(`${base}/${i.id}`)}
                  />
                ))}
              </tbody>
            </table>
          )}
          <BulkBar count={shown.length} noun="issue">
            <Button size="xs" variant="white" onClick={() => setExporting('selected')}>
              Export ({shown.length})
            </Button>
            {deleted ? (
              <Button
                size="xs"
                variant="white"
                loading={bulk.restore.isPending}
                onClick={() => runBulk('restore')}
              >
                Restore ({shown.length})
              </Button>
            ) : (
              <Button
                size="xs"
                variant="white"
                color="red"
                onClick={() => {
                  setReason('');
                  setConfirmDelete(true);
                }}
              >
                Delete ({shown.length})
              </Button>
            )}
            <Button size="xs" variant="subtle" c="var(--sheet)" onClick={() => setSelected([])}>
              Clear
            </Button>
          </BulkBar>
        </div>
        {issueId && (
          <IssueInspector
            projectId={project.id}
            issueId={issueId}
            onClose={() => void navigate(base)}
          />
        )}
      </div>

      <FilterPanel
        projectId={project.id}
        opened={panel}
        onClose={() => setPanel(false)}
        filters={filters}
        onChange={change}
      />
      <ExportModal
        key={exporting ?? 'closed'}
        projectId={project.id}
        opened={exporting !== null}
        onClose={() => setExporting(null)}
        ids={exporting === 'selected' ? shown : []}
        query={query as Filters}
        total={items.length}
      />
      <Modal
        opened={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${issueCount(shown.length)}?`}
      >
        <Stack>
          <Text size="sm">
            Only the issues you may delete are deleted; the others are listed with the reason.
          </Text>
          <Textarea
            label="Reason (optional)"
            autosize
            minRows={2}
            value={reason}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setReason(value);
            }}
          />
          <ErrorAlert error={bulk.remove.error} />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button color="red" loading={bulk.remove.isPending} onClick={() => runBulk('remove')}>
              Delete
            </Button>
          </Group>
        </Stack>
      </Modal>
      <CreateIssueModal
        projectId={project.id}
        opened={creating}
        onClose={() => setCreating(false)}
        onCreated={(issue) => {
          setCreating(false);
          void navigate(`${base}/${issue.id}`);
        }}
      />
    </div>
  );
}

function IssueRow({
  issue: i,
  today,
  active,
  checked,
  onCheck,
  onOpen,
}: {
  issue: Issue;
  today: string;
  active: boolean;
  checked: boolean;
  onCheck: (on: boolean) => void;
  onOpen: () => void;
}) {
  const late = i.dueDate !== null && i.dueDate < today && i.status !== 'closed';
  return (
    <tr
      data-testid={`issue-${i.number}`}
      className={active ? 'is-active' : checked ? 'is-selected' : undefined}
      style={{ cursor: 'pointer' }}
      onClick={onOpen}
    >
      <td onClick={(e) => e.stopPropagation()}>
        <Checkbox
          size="xs"
          aria-label={`Select #${i.number}`}
          checked={checked}
          onChange={(e) => onCheck(e.currentTarget.checked)}
        />
      </td>
      <td className="is-mono">#{i.number}</td>
      <td>
        <button
          type="button"
          className="apc-cell-link"
          aria-label={`Open #${i.number} ${i.title}`}
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
        >
          <span className="apc-cell-file-name">{i.title}</span>
        </button>
      </td>
      <td>
        <StatusDot color={issueStatusColor(i.status)} label={ISSUE_STATUS_LABELS[i.status]} />
      </td>
      <td>{i.type.name}</td>
      <td>{i.priority ? ISSUE_PRIORITY_LABELS[i.priority] : '—'}</td>
      <td>{i.assignee?.name ?? '—'}</td>
      <td className={late ? 'is-mono apc-late' : 'is-mono'} title={late ? 'Overdue' : undefined}>
        {i.dueDate ? formatDay(i.dueDate) : '—'}
      </td>
      <td>{i.createdBy.name}</td>
    </tr>
  );
}
