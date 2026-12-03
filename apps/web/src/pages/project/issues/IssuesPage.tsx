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
  Badge,
  Button,
  Checkbox,
  Group,
  Modal,
  Skeleton,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router';
import { useIssueBulk, useIssueConfig, useIssues } from '../../../api/hooks.js';
import { ErrorAlert } from '../../../components/ErrorAlert.js';
import { IssueDrawer } from './IssueDrawer.js';
import { CreateIssueModal } from './CreateIssueModal.js';
import {
  activeFilterCount,
  ExportModal,
  FilterPanel,
  QuickFilters,
  SavedFilters,
  withValue,
  type Filters,
} from './IssueFilters.js';
import { ISSUE_STATUS_COLORS } from './labels.js';

const COLUMNS: { label: string; sort?: IssueSortField }[] = [
  { label: '#', sort: 'number' },
  { label: 'Başlık', sort: 'title' },
  { label: 'Tip' },
  { label: 'Durum', sort: 'status' },
  { label: 'Öncelik', sort: 'priority' },
  { label: 'Atanan' },
  { label: 'Termin', sort: 'dueDate' },
  { label: 'Oluşturan' },
];

/**
 * Issues listesi (dilim 2.3b; 2.6c): arama, hızlı/kayıtlı süzgeçler, süzgeç paneli, sıralanabilir
 * sütunlar, seçim ile toplu silme/geri yükleme ve dışa aktarma; ayrıntı paneli (`/issues/:issueId`).
 */
export function IssuesPage() {
  const project = useOutletContext<Project>();
  const { issueId = null } = useParams();
  const navigate = useNavigate();
  const [filters, setFilters] = useState<Filters>({});
  const [deleted, setDeleted] = useState(false);
  const [panel, setPanel] = useState(false);
  const [creating, setCreating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reason, setReason] = useState('');
  const [result, setResult] = useState<{ action: string; r: BulkIssueResult } | null>(null);
  const query = { ...filters, ...(deleted && { deleted: 'true' }) } as IssueListQuery;
  const issues = useIssues(project.id, query);
  const config = useIssueConfig(project.id);
  const bulk = useIssueBulk(project.id);
  const today = new Date().toISOString().slice(0, 10);
  const items = issues.data?.items ?? [];
  const level = issues.data?.myLevel ?? 'none';
  const canCreate = toolAtLeast('issues', level, 'company');
  // Tipe göre görünürlük (2.6b): hiçbir tip görünmüyorsa Issue açılamaz
  const visible = config.data?.visibleTypeIds ?? null;
  const noTypes = visible !== null && visible.length === 0;
  const base = `/projects/${project.id}/issues`;
  const count = activeFilterCount(filters);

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
          setResult({ action: action === 'remove' ? 'silindi' : 'geri yüklendi', r });
          setSelected([]);
          setConfirmDelete(false);
        },
      },
    );
  const numberOf = (id: string) => items.find((i) => i.id === id)?.number;

  return (
    <Stack>
      <Group align="flex-end">
        <TextInput
          label="Ara"
          aria-label="Issue ara"
          placeholder="Başlık veya numara"
          value={filters.q ?? ''}
          onChange={(e) => {
            const value = e.currentTarget.value;
            change(withValue(filters, 'q', value.trim() ? value : null));
          }}
          w={220}
        />
        <Button variant="default" onClick={() => setPanel(true)}>
          Süzgeçler{count ? ` (${count})` : ''}
        </Button>
        <SavedFilters
          projectId={project.id}
          filters={filters}
          canShare={toolAtLeast('issues', level, 'manage')}
          onApply={change}
        />
        {count > 0 && (
          <Button
            variant="subtle"
            onClick={() =>
              change(
                withValue(withValue({}, 'sort', filters.sort ?? null), 'dir', filters.dir ?? null),
              )
            }
          >
            Temizle
          </Button>
        )}
        {canCreate && (
          <Checkbox
            label="Silinenler"
            checked={deleted}
            onChange={(e) => {
              const on = e.currentTarget.checked;
              setDeleted(on);
              setSelected([]);
            }}
            mb={8}
          />
        )}
        <Button
          ml="auto"
          variant="default"
          disabled={items.length === 0}
          onClick={() => setExporting(true)}
        >
          {shown.length ? `Dışa aktar (${shown.length})` : 'Dışa aktar'}
        </Button>
        {canCreate && (
          <Tooltip
            label="Görebildiğiniz Issue tipi yok; yöneticiden tip görünürlüğü isteyin"
            disabled={!noTypes}
          >
            <Button disabled={noTypes} onClick={() => setCreating(true)}>
              Yeni Issue
            </Button>
          </Tooltip>
        )}
      </Group>
      <QuickFilters filters={filters} onChange={change} />

      {shown.length > 0 && (
        <Group gap="xs" data-testid="bulk-bar">
          <Text size="sm">{shown.length} Issue seçili</Text>
          {deleted ? (
            <Button
              size="xs"
              variant="light"
              loading={bulk.restore.isPending}
              onClick={() => runBulk('restore')}
            >
              Geri yükle ({shown.length})
            </Button>
          ) : (
            <Button
              size="xs"
              color="red"
              variant="light"
              onClick={() => {
                setReason('');
                setConfirmDelete(true);
              }}
            >
              Sil ({shown.length})
            </Button>
          )}
          <Button size="xs" variant="subtle" onClick={() => setSelected([])}>
            Seçimi kaldır
          </Button>
        </Group>
      )}
      {result && (
        <Alert
          color={result.r.failed.length ? 'orange' : 'green'}
          withCloseButton
          onClose={() => setResult(null)}
          data-testid="bulk-result"
        >
          {result.r.done.length} Issue {result.action}.
          {result.r.failed.map((f) => (
            <Text key={f.id} size="sm">
              {numberOf(f.id) ? `#${numberOf(f.id)}` : 'Issue'}: {f.message}
            </Text>
          ))}
        </Alert>
      )}

      <ErrorAlert error={issues.error ?? bulk.restore.error} />
      {issues.isPending && <Skeleton h={160} />}
      {issues.data && items.length === 0 && (
        <Text c="dimmed">
          {level === 'none'
            ? 'Issues aracında yetkiniz yok; yalnızca size atanan veya izlediğiniz kayıtlar görünür.'
            : deleted
              ? 'Silinmiş Issue yok.'
              : 'Issue yok.'}
        </Text>
      )}
      {items.length > 0 && (
        <Table highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th w={32}>
                <Checkbox
                  aria-label="Tümünü seç"
                  checked={allChecked}
                  indeterminate={shown.length > 0 && !allChecked}
                  onChange={(e) =>
                    setSelected(e.currentTarget.checked ? items.map((i) => i.id) : [])
                  }
                />
              </Table.Th>
              {COLUMNS.map((c) => (
                <Table.Th key={c.label}>
                  {c.sort ? (
                    <SortHeader
                      label={c.label}
                      active={(filters.sort ?? 'number') === c.sort}
                      dir={filters.sort ? (filters.dir ?? 'asc') : 'desc'}
                      onClick={() => c.sort && sortBy(c.sort)}
                    />
                  ) : (
                    c.label
                  )}
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {items.map((i) => (
              <IssueRow
                key={i.id}
                issue={i}
                today={today}
                checked={shown.includes(i.id)}
                onCheck={(on) => toggle(i.id, on)}
                onOpen={() => void navigate(`${base}/${i.id}`)}
              />
            ))}
          </Table.Tbody>
        </Table>
      )}

      <FilterPanel
        projectId={project.id}
        opened={panel}
        onClose={() => setPanel(false)}
        filters={filters}
        onChange={change}
      />
      <ExportModal
        key={exporting ? 'open' : 'closed'}
        projectId={project.id}
        opened={exporting}
        onClose={() => setExporting(false)}
        ids={shown}
        query={query as Filters}
        total={items.length}
      />
      <Modal
        opened={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`${shown.length} Issue silinsin mi?`}
      >
        <Stack>
          <Text size="sm">
            Yalnızca silme yetkiniz olanlar silinir; diğerleri nedeniyle listelenir.
          </Text>
          <Textarea
            label="Silme nedeni (isteğe bağlı)"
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
              Vazgeç
            </Button>
            <Button color="red" loading={bulk.remove.isPending} onClick={() => runBulk('remove')}>
              Sil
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
      <IssueDrawer projectId={project.id} issueId={issueId} onClose={() => void navigate(base)} />
    </Stack>
  );
}

function SortHeader({
  label,
  active,
  dir,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: string;
  onClick: () => void;
}) {
  return (
    <UnstyledButton
      onClick={onClick}
      fw={600}
      fz="sm"
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
      aria-label={`${label} sütununa göre sırala`}
    >
      {label}
      {active ? (dir === 'asc' ? ' ▲' : ' ▼') : ''}
    </UnstyledButton>
  );
}

function IssueRow({
  issue: i,
  today,
  checked,
  onCheck,
  onOpen,
}: {
  issue: Issue;
  today: string;
  checked: boolean;
  onCheck: (on: boolean) => void;
  onOpen: () => void;
}) {
  const late = i.dueDate !== null && i.dueDate < today && i.status !== 'closed';
  return (
    <Table.Tr data-testid={`issue-${i.number}`} style={{ cursor: 'pointer' }} onClick={onOpen}>
      <Table.Td onClick={(e) => e.stopPropagation()}>
        <Checkbox
          aria-label={`#${i.number} seç`}
          checked={checked}
          onChange={(e) => onCheck(e.currentTarget.checked)}
        />
      </Table.Td>
      <Table.Td>{i.number}</Table.Td>
      <Table.Td>
        <Text size="sm" fw={500}>
          {i.title}
        </Text>
      </Table.Td>
      <Table.Td>
        <Text size="sm">{i.type.name}</Text>
      </Table.Td>
      <Table.Td>
        <Badge color={ISSUE_STATUS_COLORS[i.status]} variant="light" tt="none">
          {ISSUE_STATUS_LABELS[i.status]}
        </Badge>
      </Table.Td>
      <Table.Td>{i.priority ? ISSUE_PRIORITY_LABELS[i.priority] : '—'}</Table.Td>
      <Table.Td>{i.assignee?.name ?? '—'}</Table.Td>
      <Table.Td>
        <Text size="sm" c={late ? 'red' : 'inherit'} fw={late ? 600 : 400}>
          {i.dueDate ?? '—'}
        </Text>
      </Table.Td>
      <Table.Td>{i.createdBy.name}</Table.Td>
    </Table.Tr>
  );
}
