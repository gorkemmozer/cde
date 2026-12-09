import {
  RFI_PRIORITY_LABELS,
  RFI_STATUS_LABELS,
  RFI_STATUSES,
  searchKey,
  type Project,
  type Rfi,
  type CustomField,
  type RfiStatus,
  type RfiType,
} from '@cde/shared';
import {
  Button,
  Checkbox,
  Drawer,
  Group,
  Modal,
  MultiSelect,
  Select,
  Skeleton,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router';
import { useMe, useRfiConfig, useRfiExport, useRfiMutations, useRfis } from '../../../api/hooks.js';
import { EmptyState } from '../../../components/apc/EmptyState.js';
import { FilterChips, type Chip } from '../../../components/apc/FilterChips.js';
import { PageHeader } from '../../../components/apc/PageHeader.js';
import { ErrorAlert } from '../../../components/ErrorAlert.js';
import { Icon } from '../../../components/Icon.js';
import { formatDay } from '../../../labels.js';
import { StatusBadge } from './StatusBadge.js';
import { RfiInspector } from './RfiDrawer.js';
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

/** "Hide closed": kapalı ve geçersiz dışındaki durumlar */
export const RFI_OPEN_FILTER: readonly RfiStatus[] = RFI_STATUSES.filter(
  (s) => s !== 'closed' && s !== 'void',
);
const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/** Süzgeç çipleri: "Ball in court: me" ve "Hide closed" aç/kapa, durum süzgeci değeriyle */
export function rfiChips(statuses: readonly string[], mine: boolean): Chip[] {
  const hideClosed = sameSet(statuses, RFI_OPEN_FILTER);
  return [
    { id: 'mine', label: 'Ball in court: me', toggle: true, on: mine },
    { id: 'hideClosed', label: 'Hide closed', toggle: true, on: hideClosed },
    ...(statuses.length && !hideClosed
      ? [
          {
            id: 'status',
            label: 'Status',
            value: statuses.map((s) => RFI_STATUS_LABELS[s as RfiStatus] ?? s).join(', '),
          },
        ]
      : []),
  ];
}

const rfiCount = (n: number) => `${n} RFI${n === 1 ? '' : 's'}`;

/**
 * RFI listesi (3.1b, ADR 0030; görünüm U2c): sayfa başlığı, arama, süzgeç çipleri ("top bende",
 * kapalıları gizle, durum), liste; yeni RFI (taslak ya da doğrudan gönder); seçilen RFI
 * inspector'da (`/rfis/:rfiId`).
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
  const [panel, setPanel] = useState(false);
  const [creating, setCreating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const base = `/projects/${project.id}/rfis`;
  const all = rfis.data?.items ?? [];
  const items = filterRfis(all, { q, statuses, mine }, me.data?.id ?? null);
  const today = new Date().toISOString().slice(0, 10);
  const chips = rfiChips(statuses, mine);
  const filtered = chips.some((c) => c.value ?? c.on);
  const clear = () => {
    setStatuses([]);
    setMine(false);
  };

  return (
    <div className="apc-page">
      <PageHeader
        title="RFIs"
        meta={rfis.data ? rfiCount(items.length) : undefined}
        actions={
          <>
            <Button
              variant="default"
              leftSection={<Icon name="download" size={16} />}
              disabled={items.length === 0}
              onClick={() => setExporting(true)}
            >
              Export
            </Button>
            {rfis.data?.canCreate && (
              <Button
                leftSection={<Icon name="plus" size={16} />}
                onClick={() => setCreating(true)}
                disabled={!config.data}
              >
                Create RFI
              </Button>
            )}
          </>
        }
        filters={
          <TextInput
            aria-label="Search RFIs"
            placeholder="Search title or number"
            leftSection={<Icon name="search" size={14} />}
            size="xs"
            value={q}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setQ(value);
            }}
            w={220}
          />
        }
      />
      <div className="apc-page-filters">
        <FilterChips
          chips={chips}
          onOpen={(id) => {
            if (id === 'mine') setMine((m) => !m);
            else if (id === 'hideClosed')
              setStatuses((s) => (sameSet(s, RFI_OPEN_FILTER) ? [] : [...RFI_OPEN_FILTER]));
            else setPanel(true);
          }}
          onRemove={(id) => id === 'status' && setStatuses([])}
          onClear={clear}
        />
      </div>
      <div className="apc-page-notices">
        <ErrorAlert error={rfis.error} />
      </div>

      <div className="apc-page-body">
        <div className="apc-page-main">
          {rfis.isPending && <Skeleton h={160} m="lg" />}
          {rfis.data && items.length === 0 && (
            <EmptyState
              icon="rfi"
              title={all.length || q ? 'No RFIs match these filters' : 'No RFIs yet'}
              action={
                filtered && (
                  <Button variant="default" onClick={clear}>
                    Clear filters
                  </Button>
                )
              }
            >
              {!all.length && rfis.data.canCreate
                ? 'Create an RFI to ask the design team a question.'
                : null}
            </EmptyState>
          )}
          {items.length > 0 && (
            <table className="apc-list" aria-label="RFIs">
              <thead>
                <tr>
                  <th>RFI</th>
                  <th>Title</th>
                  <th>Status</th>
                  <th>Ball in court</th>
                  <th>Manager</th>
                  <th>Priority</th>
                  <th>Due date</th>
                  <th>Created by</th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => {
                  const overdue =
                    r.dueDate !== null &&
                    r.dueDate < today &&
                    r.status !== 'closed' &&
                    r.status !== 'void';
                  const open = () => void navigate(`${base}/${r.id}`);
                  return (
                    <tr
                      key={r.id}
                      data-testid={`rfi-row-${r.number}`}
                      className={r.id === rfiId ? 'is-active' : undefined}
                      style={{ cursor: 'pointer' }}
                      onClick={open}
                    >
                      <td className="is-mono">#{r.number}</td>
                      <td>
                        <button
                          type="button"
                          className="apc-cell-link"
                          aria-label={`Open RFI #${r.number} ${r.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            open();
                          }}
                        >
                          <span className="apc-cell-file-name">{r.title}</span>
                        </button>
                      </td>
                      <td>
                        <StatusBadge status={r.status} />
                      </td>
                      <td>{r.ballInCourt.map((p) => p.name).join(', ') || '—'}</td>
                      <td>{r.manager?.name ?? '—'}</td>
                      <td>{r.priority ? RFI_PRIORITY_LABELS[r.priority] : '—'}</td>
                      <td
                        className={overdue ? 'is-mono apc-late' : 'is-mono'}
                        title={overdue ? 'Overdue' : undefined}
                      >
                        {r.dueDate ? formatDay(r.dueDate) : '—'}
                      </td>
                      <td>{r.createdBy.name}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        {rfiId && (
          <RfiInspector projectId={project.id} rfiId={rfiId} onClose={() => void navigate(base)} />
        )}
      </div>

      <Drawer opened={panel} onClose={() => setPanel(false)} position="right" title="Filters">
        <Stack gap="sm">
          <MultiSelect
            label="Status"
            aria-label="Status filter"
            data={RFI_STATUSES.map((s) => ({ value: s, label: RFI_STATUS_LABELS[s] }))}
            value={statuses}
            onChange={setStatuses}
            searchable
            clearable
          />
          <Group justify="space-between">
            <Button variant="subtle" onClick={clear}>
              Clear all
            </Button>
            <Button onClick={() => setPanel(false)}>Done</Button>
          </Group>
        </Stack>
      </Drawer>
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
    </div>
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
    <Modal opened={opened} onClose={onClose} title="Create RFI" size="xl">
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
          { label: 'Save as draft', variant: 'default', onClick: (v) => create(v, true) },
          { label: 'Submit', onClick: (v) => create(v, false) },
        ]}
      />
    </Modal>
  );
}

const EXPORT_KINDS = [
  { value: 'xlsx', label: 'Excel (list)' },
  { value: 'pdf-summary', label: 'PDF summary (table)' },
  { value: 'pdf-detail', label: 'PDF detailed (one section per RFI)' },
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
  const [title, setTitle] = useState('RFI report');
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
    <Modal opened onClose={onClose} title="Export RFIs">
      <Stack>
        <Text size="sm" c="dimmed">
          The {rfiCount(ids.length)} in the list will be exported.
        </Text>
        <Select
          label="Format"
          aria-label="Report format"
          data={EXPORT_KINDS}
          value={kind}
          allowDeselect={false}
          onChange={(k) => k && setKind(k)}
        />
        <TextInput
          label="Report title"
          value={title}
          maxLength={200}
          onChange={(e) => {
            const value = e.currentTarget.value;
            setTitle(value);
          }}
        />
        {toggle('cover', 'Cover page', kind !== 'xlsx')}
        {toggle('customFields', 'Custom fields', kind !== 'pdf-summary')}
        {toggle('responses', 'Responses', detail)}
        {toggle('comments', 'Comments', detail)}
        {toggle('photos', 'Photos', detail)}
        <ErrorAlert error={exp.error} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancel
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
            Download report
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
