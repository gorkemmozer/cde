import {
  ISSUE_STATUSES,
  ISSUE_PRIORITY_LABELS,
  ISSUE_STATUS_LABELS,
  toolAtLeast,
  type IssueListQuery,
  type Project,
} from '@cde/shared';
import {
  Badge,
  Button,
  Checkbox,
  Group,
  MultiSelect,
  Select,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router';
import { useIssueConfig, useIssues } from '../../../api/hooks.js';
import { ErrorAlert } from '../../../components/ErrorAlert.js';
import { IssueDrawer } from './IssueDrawer.js';
import { CreateIssueModal } from './CreateIssueModal.js';
import { ISSUE_STATUS_COLORS } from './labels.js';

// Süzgeçte tüm durumlar (pasife alınmış durumda kalan Issue da bulunabilsin)
const STATUS_OPTIONS = ISSUE_STATUSES.map((value) => ({
  value,
  label: ISSUE_STATUS_LABELS[value],
}));

/** Issues listesi (dilim 2.3b): süzgeçler, oluşturma, ayrıntı paneli (`/issues/:issueId`) */
export function IssuesPage() {
  const project = useOutletContext<Project>();
  const { issueId = null } = useParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState<string[]>([]);
  const [typeId, setTypeId] = useState<string | null>(null);
  const [mine, setMine] = useState(false);
  const [overdue, setOverdue] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const query: IssueListQuery = {
    ...(status.length && { status: status.join(',') }),
    ...(typeId && { typeId }),
    ...(mine && { assignedToMe: 'true' }),
    ...(overdue && { overdue: 'true' }),
    ...(q.trim() && { q: q.trim() }),
    ...(deleted && { deleted: 'true' }),
  } as IssueListQuery;
  const issues = useIssues(project.id, query);
  const config = useIssueConfig(project.id);
  const today = new Date().toISOString().slice(0, 10);
  const canCreate = issues.data && toolAtLeast('issues', issues.data.myLevel, 'company');
  // Tipe göre görünürlük (2.6b): süzgeçte yalnızca görünen tipler; hiçbiri yoksa Issue açılamaz
  const visible = config.data?.visibleTypeIds ?? null;
  const noTypes = visible !== null && visible.length === 0;
  const base = `/projects/${project.id}/issues`;

  return (
    <Stack>
      <Group align="flex-end">
        <TextInput
          label="Ara"
          aria-label="Issue ara"
          placeholder="Başlık veya numara"
          value={q}
          onChange={(e) => {
            const value = e.currentTarget.value;
            setQ(value);
          }}
          w={220}
        />
        <MultiSelect
          label="Durum"
          aria-label="Durum süzgeci"
          data={STATUS_OPTIONS}
          value={status}
          onChange={setStatus}
          clearable
          w={240}
        />
        <Select
          label="Tip"
          aria-label="Tip süzgeci"
          data={(config.data?.categories ?? [])
            .map((c) => ({
              group: c.name,
              items: c.types
                .filter((t) => !visible || visible.includes(t.id))
                .map((t) => ({ value: t.id, label: t.name })),
            }))
            .filter((g) => g.items.length > 0)}
          value={typeId}
          onChange={setTypeId}
          clearable
          searchable
          w={200}
        />
        <Checkbox
          label="Bana atananlar"
          checked={mine}
          onChange={(e) => setMine(e.currentTarget.checked)}
          mb={8}
        />
        <Checkbox
          label="Termini geçmiş"
          checked={overdue}
          onChange={(e) => setOverdue(e.currentTarget.checked)}
          mb={8}
        />
        {canCreate && (
          <Checkbox
            label="Silinenler"
            checked={deleted}
            onChange={(e) => setDeleted(e.currentTarget.checked)}
            mb={8}
          />
        )}
        {canCreate && (
          <Tooltip
            label="Görebildiğiniz Issue tipi yok; yöneticiden tip görünürlüğü isteyin"
            disabled={!noTypes}
          >
            <Button ml="auto" disabled={noTypes} onClick={() => setCreating(true)}>
              Yeni Issue
            </Button>
          </Tooltip>
        )}
      </Group>

      <ErrorAlert error={issues.error} />
      {issues.isPending && <Skeleton h={160} />}
      {issues.data && issues.data.items.length === 0 && (
        <Text c="dimmed">
          {issues.data.myLevel === 'none'
            ? 'Issues aracında yetkiniz yok; yalnızca size atanan veya izlediğiniz kayıtlar görünür.'
            : deleted
              ? 'Silinmiş Issue yok.'
              : 'Issue yok.'}
        </Text>
      )}
      {issues.data && issues.data.items.length > 0 && (
        <Table highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>#</Table.Th>
              <Table.Th>Başlık</Table.Th>
              <Table.Th>Tip</Table.Th>
              <Table.Th>Durum</Table.Th>
              <Table.Th>Öncelik</Table.Th>
              <Table.Th>Atanan</Table.Th>
              <Table.Th>Termin</Table.Th>
              <Table.Th>Oluşturan</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {issues.data.items.map((i) => {
              const late = i.dueDate !== null && i.dueDate < today && i.status !== 'closed';
              return (
                <Table.Tr
                  key={i.id}
                  data-testid={`issue-${i.number}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => void navigate(`${base}/${i.id}`)}
                >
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
            })}
          </Table.Tbody>
        </Table>
      )}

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
