import {
  RFI_PRIORITY_LABELS,
  RFI_STATUS_LABELS,
  RFI_STATUSES,
  searchKey,
  type Project,
  type Rfi,
  type RfiType,
} from '@cde/shared';
import {
  Button,
  Checkbox,
  Group,
  Modal,
  MultiSelect,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
} from '@mantine/core';
import { useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router';
import { useMe, useRfiConfig, useRfiMutations, useRfis } from '../../../api/hooks.js';
import { ErrorAlert } from '../../../components/ErrorAlert.js';
import { formatDate } from '../../../labels.js';
import { StatusBadge } from './StatusBadge.js';
import { RfiDrawer } from './RfiDrawer.js';
import { RfiForm, toRfiInput, valuesForType, type RfiFormValues } from './RfiForm.js';

/** Liste süzgeci (istemcide; liste görünürlüğü API'de) */
export function filterRfis(
  items: readonly Rfi[],
  f: { q: string; statuses: readonly string[]; mine: boolean },
  me: string | null,
): Rfi[] {
  const q = searchKey(f.q.trim());
  return items.filter(
    (r) =>
      (!q || searchKey(r.title).includes(q) || String(r.number) === f.q.trim()) &&
      (f.statuses.length === 0 || f.statuses.includes(r.status)) &&
      (!f.mine || r.ballInCourt.some((p) => p.principalType === 'member' && p.principalId === me)),
  );
}

/**
 * RFI listesi (dilim 3.1b, ADR 0030): arama, durum süzgeci, "top bende"; yeni RFI (taslak ya da
 * doğrudan gönder); ayrıntı paneli `/rfis/:rfiId`.
 */
export function RfisPage() {
  const project = useOutletContext<Project>();
  const { rfiId = null } = useParams();
  const navigate = useNavigate();
  const me = useMe();
  const rfis = useRfis(project.id);
  const config = useRfiConfig(project.id);
  const [q, setQ] = useState('');
  const [statuses, setStatuses] = useState<string[]>([]);
  const [mine, setMine] = useState(false);
  const [creating, setCreating] = useState(false);
  const base = `/projects/${project.id}/rfis`;
  const items = filterRfis(rfis.data?.items ?? [], { q, statuses, mine }, me.data?.id ?? null);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <Stack>
      <Group align="flex-end">
        <TextInput
          label="Ara"
          aria-label="RFI ara"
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
          data={RFI_STATUSES.map((s) => ({ value: s, label: RFI_STATUS_LABELS[s] }))}
          value={statuses}
          onChange={setStatuses}
          searchable
          clearable
          w={280}
        />
        <Checkbox
          label="Top bende"
          checked={mine}
          onChange={(e) => {
            const on = e.currentTarget.checked;
            setMine(on);
          }}
          mb={8}
        />
        {rfis.data?.canCreate && (
          <Button ml="auto" onClick={() => setCreating(true)} disabled={!config.data}>
            Yeni RFI
          </Button>
        )}
      </Group>
      <ErrorAlert error={rfis.error} />
      {rfis.isPending && <Skeleton h={160} />}
      {rfis.data && items.length === 0 && (
        <Text c="dimmed">
          {rfis.data.items.length ? 'Süzgece uyan RFI yok.' : 'Henüz RFI yok.'}
        </Text>
      )}
      {items.length > 0 && (
        <Table highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>#</Table.Th>
              <Table.Th>Başlık</Table.Th>
              <Table.Th>Durum</Table.Th>
              <Table.Th>Top kimde</Table.Th>
              <Table.Th>Yönetici</Table.Th>
              <Table.Th>Öncelik</Table.Th>
              <Table.Th>Termin</Table.Th>
              <Table.Th>Oluşturan</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {items.map((r) => {
              const overdue =
                r.dueDate !== null &&
                r.dueDate < today &&
                r.status !== 'closed' &&
                r.status !== 'void';
              return (
                <Table.Tr
                  key={r.id}
                  data-testid={`rfi-row-${r.number}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => void navigate(`${base}/${r.id}`)}
                >
                  <Table.Td>{r.number}</Table.Td>
                  <Table.Td>{r.title}</Table.Td>
                  <Table.Td>
                    <StatusBadge status={r.status} />
                  </Table.Td>
                  <Table.Td>{r.ballInCourt.map((p) => p.name).join(', ') || '—'}</Table.Td>
                  <Table.Td>{r.manager?.name ?? '—'}</Table.Td>
                  <Table.Td>{r.priority ? RFI_PRIORITY_LABELS[r.priority] : '—'}</Table.Td>
                  <Table.Td {...(overdue && { c: 'red' })}>
                    {r.dueDate ? formatDate(r.dueDate) : '—'}
                  </Table.Td>
                  <Table.Td>{r.createdBy.name}</Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      )}
      {config.data && (
        <CreateRfiModal
          key={creating ? 'open' : 'closed'}
          projectId={project.id}
          opened={creating}
          types={config.data.types.filter((t) => t.active)}
          onClose={() => setCreating(false)}
          onCreated={(r) => {
            setCreating(false);
            void navigate(`${base}/${r.id}`);
          }}
        />
      )}
      <RfiDrawer projectId={project.id} rfiId={rfiId} onClose={() => void navigate(base)} />
    </Stack>
  );
}

function CreateRfiModal({
  projectId,
  opened,
  types,
  onClose,
  onCreated,
}: {
  projectId: string;
  opened: boolean;
  types: RfiType[];
  onClose: () => void;
  onCreated: (r: Rfi) => void;
}) {
  const m = useRfiMutations(projectId);
  const initial = valuesForType(types.find((t) => t.isDefault) ?? types[0] ?? null);
  const create = (v: RfiFormValues, draft: boolean) =>
    m.create.mutate(
      { ...toRfiInput(v), ...(v.typeId && { typeId: v.typeId }), draft },
      { onSuccess: onCreated },
    );
  return (
    <Modal opened={opened} onClose={onClose} title="Yeni RFI" size="xl">
      <ErrorAlert error={m.create.error} />
      <RfiForm
        projectId={projectId}
        types={types}
        initial={initial}
        typeEditable
        submitting={m.create.isPending}
        onCancel={onClose}
        actions={[
          { label: 'Taslak kaydet', variant: 'default', onClick: (v) => create(v, true) },
          { label: 'Gönder', onClick: (v) => create(v, false) },
        ]}
      />
    </Modal>
  );
}
