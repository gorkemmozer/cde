import {
  RFI_PRIORITY_LABELS,
  RFI_STATUS_LABELS,
  RFI_STATUSES,
  searchKey,
  type Project,
  type Rfi,
  type CustomField,
  type RfiType,
} from '@cde/shared';
import {
  Button,
  Checkbox,
  Group,
  Modal,
  MultiSelect,
  Select,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
} from '@mantine/core';
import { useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router';
import { useMe, useRfiConfig, useRfiExport, useRfiMutations, useRfis } from '../../../api/hooks.js';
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
  const [exporting, setExporting] = useState(false);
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
        <Button
          ml="auto"
          variant="default"
          disabled={items.length === 0}
          onClick={() => setExporting(true)}
        >
          Dışa aktar
        </Button>
        {rfis.data?.canCreate && (
          <Button onClick={() => setCreating(true)} disabled={!config.data}>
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
          customFields={config.data.customFields}
          onClose={() => setCreating(false)}
          onCreated={(r) => {
            setCreating(false);
            void navigate(`${base}/${r.id}`);
          }}
        />
      )}
      {exporting && (
        <ExportModal
          projectId={project.id}
          ids={items.map((r) => r.id)}
          onClose={() => setExporting(false)}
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
  customFields,
  onClose,
  onCreated,
}: {
  projectId: string;
  opened: boolean;
  types: RfiType[];
  customFields: CustomField[];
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
        customFields={customFields}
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

const EXPORT_KINDS = [
  { value: 'xlsx', label: 'Excel (liste)' },
  { value: 'pdf-summary', label: 'PDF özet (tablo)' },
  { value: 'pdf-detail', label: 'PDF ayrıntılı (RFI başına)' },
];

/** Listede görünen (süzülmüş) RFI'ların raporu (3.1e) */
function ExportModal({
  projectId,
  ids,
  onClose,
}: {
  projectId: string;
  ids: string[];
  onClose: () => void;
}) {
  const exp = useRfiExport(projectId);
  const [kind, setKind] = useState('xlsx');
  const [title, setTitle] = useState('RFI raporu');
  const [opts, setOpts] = useState({
    cover: true,
    customFields: true,
    responses: true,
    comments: true,
    photos: true,
  });
  const detail = kind === 'pdf-detail';
  const toggle = (k: keyof typeof opts, label: string, show = true) =>
    show && (
      <Checkbox
        label={label}
        checked={opts[k]}
        onChange={(e) => {
          const on = e.currentTarget.checked;
          setOpts((o) => ({ ...o, [k]: on }));
        }}
      />
    );
  return (
    <Modal opened onClose={onClose} title="RFI raporu">
      <Stack>
        <Text size="sm" c="dimmed">
          Listede görünen {ids.length} RFI rapora alınır.
        </Text>
        <Select
          label="Biçim"
          aria-label="Rapor biçimi"
          data={EXPORT_KINDS}
          value={kind}
          allowDeselect={false}
          onChange={(k) => k && setKind(k)}
        />
        <TextInput
          label="Başlık"
          value={title}
          maxLength={200}
          onChange={(e) => {
            const value = e.currentTarget.value;
            setTitle(value);
          }}
        />
        {toggle('cover', 'Kapak sayfası', kind !== 'xlsx')}
        {toggle('customFields', 'Özel alanlar', kind !== 'pdf-summary')}
        {toggle('responses', 'Yanıtlar', detail)}
        {toggle('comments', 'Yorumlar', detail)}
        {toggle('photos', 'Fotoğraflar', detail)}
        <ErrorAlert error={exp.error} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            disabled={!title.trim()}
            loading={exp.isPending}
            onClick={() =>
              exp.mutate(
                {
                  format: kind === 'xlsx' ? 'xlsx' : 'pdf',
                  layout: detail ? 'detail' : 'summary',
                  title: title.trim(),
                  ids,
                  options: opts,
                },
                { onSuccess: onClose },
              )
            }
          >
            İndir
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
