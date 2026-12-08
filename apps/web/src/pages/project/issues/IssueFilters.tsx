import {
  BCF_EXPORT_LIMIT,
  ISSUE_EXPORT_LIMITS,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  ISSUE_STATUSES,
  ISSUE_STATUS_LABELS,
  isListKind,
  type IssueExportInput,
  type IssuePriority,
  type IssueStatus,
} from '@cde/shared';
import {
  ActionIcon,
  Button,
  Checkbox,
  Drawer,
  Group,
  Modal,
  MultiSelect,
  Popover,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useState } from 'react';
import {
  useIssueConfig,
  useLocations,
  useIssueExport,
  useIssueFilterMutations,
  useIssueFilters,
  useMembers,
} from '../../../api/hooks.js';
import { locationOptions } from '../Locations.js';
import { ErrorAlert } from '../../../components/ErrorAlert.js';
import type { Chip } from '../../../components/apc/FilterChips.js';
import { Icon } from '../../../components/Icon.js';
import { usePrincipalOptions } from './principals.js';

/** Liste sorgusu: adres dizgileri (`IssueListQuery`); boş değer anahtarı kaldırır */
export type Filters = Record<string, string>;

export const csvOf = (f: Filters, key: string) => (f[key] ? f[key].split(',') : []);
export function withValue(f: Filters, key: string, value: string | string[] | null): Filters {
  const v = Array.isArray(value) ? value.join(',') : (value ?? '');
  const rest = Object.fromEntries(Object.entries(f).filter(([k]) => k !== key));
  return v ? { ...rest, [key]: v } : rest;
}

/** "1 issue" / "3 issues" (+ ek) */
export const issueCount = (n: number, suffix = '') =>
  `${n} issue${n === 1 ? '' : 's'}${suffix ? ` ${suffix}` : ''}`;

/** Görünümü değiştirmeyen anahtarlar (sayılmaz): sıralama */
const VIEW_KEYS = ['sort', 'dir'];
export const activeFilterCount = (f: Filters) =>
  Object.keys(f).filter((k) => !VIEW_KEYS.includes(k) && k !== 'q').length;

const STATUS_OPTIONS = ISSUE_STATUSES.map((value) => ({
  value,
  label: ISSUE_STATUS_LABELS[value],
}));
const OPEN_STATUSES = ISSUE_STATUSES.filter((s) => s !== 'closed').join(',');
const PRIORITY_OPTIONS = [
  { value: 'none', label: 'None' },
  ...ISSUE_PRIORITIES.map((value) => ({ value, label: ISSUE_PRIORITY_LABELS[value] })),
];

/** Hızlı süzgeçler: tek tıkla açılıp kapanan çipler */
const QUICK: { id: string; label: string }[] = [
  { id: 'assignedToMe', label: 'Assigned to me' },
  { id: 'createdByMe', label: 'Created by me' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'hideClosed', label: 'Hide closed' },
];

/** Paneldeki süzgeçler; çip etiketi ve kaldırınca silinen anahtarlar */
const PANEL: { id: string; label: string; keys: string[] }[] = [
  { id: 'status', label: 'Status', keys: ['status'] },
  { id: 'typeIds', label: 'Type', keys: ['typeIds'] },
  { id: 'assignee', label: 'Assigned to', keys: ['assignee'] },
  { id: 'createdBy', label: 'Created by', keys: ['createdBy'] },
  { id: 'priority', label: 'Priority', keys: ['priority'] },
  { id: 'rootCauseIds', label: 'Root cause', keys: ['rootCauseIds'] },
  { id: 'locationIds', label: 'Location', keys: ['locationIds'] },
  { id: 'due', label: 'Due date', keys: ['dueFrom', 'dueTo'] },
  { id: 'created', label: 'Created', keys: ['createdFrom', 'createdTo'] },
  { id: 'published', label: 'Published', keys: ['published'] },
  { id: 'custom', label: 'Custom fields', keys: ['custom'] },
];

/** Çipte gösterilecek adlar (kimlik → ad) */
export interface FilterNames {
  [key: string]: ReadonlyMap<string, string> | undefined;
}

const dayText = (d: string | undefined) => (d ? d.split('-').reverse().join('/') : '…');

/**
 * Süzgeç çipleri: önce hızlı süzgeçler (aç/kapa), sonra paneldeki süzgeçlerden ayarlı olanlar
 * (değeriyle). "Hide closed" durum süzgecini kullanır; o zaman durum çipi ayrıca gösterilmez.
 */
export function issueChips(f: Filters, names: FilterNames): Chip[] {
  const hideClosed = f.status === OPEN_STATUSES;
  const quick: Chip[] = QUICK.map((q) => ({
    id: q.id,
    label: q.label,
    toggle: true,
    on: q.id === 'hideClosed' ? hideClosed : f[q.id] === 'true',
  }));
  const named = (key: string, ids: string[]) =>
    ids.map((id) => names[key]?.get(id) ?? (id === 'none' ? 'None' : '…')).join(', ');
  const value = (id: string): string | undefined => {
    switch (id) {
      case 'status':
        return hideClosed
          ? undefined
          : csvOf(f, 'status')
              .map((s) => ISSUE_STATUS_LABELS[s as IssueStatus] ?? s)
              .join(', ') || undefined;
      case 'priority':
        return (
          csvOf(f, 'priority')
            .map((p) => (p === 'none' ? 'None' : (ISSUE_PRIORITY_LABELS[p as IssuePriority] ?? p)))
            .join(', ') || undefined
        );
      case 'due':
      case 'created': {
        const [from, to] = id === 'due' ? ['dueFrom', 'dueTo'] : ['createdFrom', 'createdTo'];
        return f[from] || f[to] ? `${dayText(f[from])} – ${dayText(f[to])}` : undefined;
      }
      case 'published':
        return f.published ? (f.published === 'true' ? 'Published' : 'Draft') : undefined;
      case 'custom': {
        const n = Object.keys(parseCustom(f.custom)).length;
        return n ? `${n} set` : undefined;
      }
      default:
        return f[id] ? named(id, csvOf(f, id)) : undefined;
    }
  };
  return [
    ...quick,
    ...PANEL.map((p) => ({ id: p.id, label: p.label, value: value(p.id) })).filter((c) => c.value),
  ];
}

/** Çipe tıklanınca: hızlı süzgeci değiştirir; paneldeki süzgeç için `null` (panel açılır) */
export function toggleQuick(f: Filters, id: string): Filters | null {
  if (id === 'hideClosed')
    return withValue(f, 'status', f.status === OPEN_STATUSES ? null : OPEN_STATUSES);
  if (QUICK.some((q) => q.id === id)) return withValue(f, id, f[id] === 'true' ? null : 'true');
  return null;
}

/** Çipteki süzgeci kaldırır */
export function removeChip(f: Filters, id: string): Filters {
  const keys = PANEL.find((p) => p.id === id)?.keys ?? [id];
  return keys.reduce((acc, k) => withValue(acc, k, null), f);
}

/** Tüm süzgeçleri kaldırır; arama ve sıralama kalır */
export const clearFilters = (f: Filters) =>
  Object.fromEntries(Object.entries(f).filter(([k]) => VIEW_KEYS.includes(k) || k === 'q'));

/** Çipler için kimlik → ad sözlükleri (tip, atanan, oluşturan, kök neden, konum) */
export function useFilterNames(projectId: string): FilterNames {
  const config = useIssueConfig(projectId);
  const members = useMembers(projectId);
  const principals = usePrincipalOptions(projectId);
  const locations = useLocations(projectId).query;
  const map = (pairs: [string, string][]) => new Map(pairs);
  return {
    typeIds: map(
      (config.data?.categories ?? []).flatMap((c) =>
        c.types.map((t): [string, string] => [t.id, t.name]),
      ),
    ),
    assignee: map([
      ['none', 'Unassigned'],
      ...principals.flatMap((g) => g.items.map((i): [string, string] => [i.value, i.label])),
    ]),
    createdBy: map((members.data ?? []).map((m) => [m.userId, m.name ?? m.username])),
    rootCauseIds: map(
      (config.data?.rootCauses ?? []).flatMap((c) =>
        c.causes.map((x): [string, string] => [x.id, x.name]),
      ),
    ),
    locationIds: map(locationOptions(locations.data?.items ?? []).map((o) => [o.value, o.label])),
  };
}

/** Ayrıntılı süzgeç paneli */
export function FilterPanel({
  projectId,
  opened,
  onClose,
  filters,
  onChange,
}: {
  projectId: string;
  opened: boolean;
  onClose: () => void;
  filters: Filters;
  onChange: (f: Filters) => void;
}) {
  const config = useIssueConfig(projectId);
  const members = useMembers(projectId);
  const principals = usePrincipalOptions(projectId);
  const locations = useLocations(projectId).query;
  const visible = config.data?.visibleTypeIds ?? null;
  const multi = (key: string) => ({
    value: csvOf(filters, key),
    onChange: (v: string[]) => onChange(withValue(filters, key, v)),
    clearable: true,
    searchable: true,
  });
  const date = (key: string, label: string) => (
    <TextInput
      type="date"
      label={label}
      value={filters[key] ?? ''}
      onChange={(e) => {
        const value = e.currentTarget.value;
        onChange(withValue(filters, key, value || null));
      }}
    />
  );
  const custom = parseCustom(filters.custom);
  const setCustom = (fieldId: string, values: string[]) => {
    const next = Object.fromEntries(
      Object.entries({ ...custom, [fieldId]: values }).filter(([, v]) => v.length > 0),
    );
    onChange(withValue(filters, 'custom', Object.keys(next).length ? JSON.stringify(next) : null));
  };
  return (
    <Drawer opened={opened} onClose={onClose} position="right" title="Filters">
      <Stack gap="sm">
        <MultiSelect label="Status" data={STATUS_OPTIONS} {...multi('status')} />
        <MultiSelect
          label="Type"
          data={(config.data?.categories ?? [])
            .map((c) => ({
              group: c.name,
              items: c.types
                .filter((t) => !visible || visible.includes(t.id))
                .map((t) => ({ value: t.id, label: t.name })),
            }))
            .filter((g) => g.items.length > 0)}
          {...multi('typeIds')}
        />
        <MultiSelect
          label="Assigned to"
          data={[
            { group: 'General', items: [{ value: 'none', label: 'Unassigned' }] },
            ...principals,
          ]}
          {...multi('assignee')}
        />
        <MultiSelect
          label="Created by"
          data={(members.data ?? []).map((m) => ({ value: m.userId, label: m.name ?? m.username }))}
          {...multi('createdBy')}
        />
        <MultiSelect label="Priority" data={PRIORITY_OPTIONS} {...multi('priority')} />
        <MultiSelect
          label="Root cause"
          data={(config.data?.rootCauses ?? []).map((c) => ({
            group: c.name,
            items: c.causes.map((x) => ({ value: x.id, label: x.name })),
          }))}
          {...multi('rootCauseIds')}
        />
        <MultiSelect
          label="Location"
          description="Includes sub-locations"
          data={locationOptions(locations.data?.items ?? [])}
          {...multi('locationIds')}
        />
        <Group grow>
          {date('dueFrom', 'Due from')}
          {date('dueTo', 'Due to')}
        </Group>
        <Group grow>
          {date('createdFrom', 'Created from')}
          {date('createdTo', 'Created to')}
        </Group>
        <Select
          label="Published"
          data={[
            { value: 'true', label: 'Published' },
            { value: 'false', label: 'Draft' },
          ]}
          value={filters.published ?? null}
          onChange={(v) => onChange(withValue(filters, 'published', v))}
          clearable
          placeholder="All"
        />
        {(config.data?.customFields ?? [])
          .filter((f) => isListKind(f.kind))
          .map((f) => (
            <MultiSelect
              key={f.id}
              label={f.name}
              data={f.options}
              value={custom[f.id] ?? []}
              onChange={(v) => setCustom(f.id, v)}
              clearable
            />
          ))}
        <Group justify="space-between">
          <Button variant="subtle" onClick={() => onChange(clearFilters(filters))}>
            Clear all
          </Button>
          <Button onClick={onClose}>Done</Button>
        </Group>
      </Stack>
    </Drawer>
  );
}

function parseCustom(raw: string | undefined): Record<string, string[]> {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, string[]>;
  } catch {
    return {};
  }
}

/** Kayıtlı süzgeçler: uygula, kaydet, güncelle, sil */
export function SavedFilters({
  projectId,
  filters,
  canShare,
  onApply,
}: {
  projectId: string;
  filters: Filters;
  /** Paylaşılan süzgeç oluşturabilir mi ("Sorunları yönet" ve üstü) */
  canShare: boolean;
  onApply: (f: Filters) => void;
}) {
  const list = useIssueFilters(projectId);
  const m = useIssueFilterMutations(projectId);
  const [opened, setOpened] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [shared, setShared] = useState(false);
  return (
    <>
      <Popover opened={opened} onChange={setOpened} position="bottom-start" width={320}>
        <Popover.Target>
          <button
            type="button"
            className="apc-chip"
            aria-expanded={opened}
            onClick={() => setOpened((o) => !o)}
          >
            Saved filters
          </button>
        </Popover.Target>
        <Popover.Dropdown>
          <Stack gap={4} data-testid="saved-filters">
            <ErrorAlert error={list.error ?? m.update.error ?? m.remove.error} />
            {(list.data ?? []).length === 0 && (
              <Text size="sm" c="dimmed">
                No saved filters yet.
              </Text>
            )}
            {list.data?.map((f) => (
              <Group key={f.id} gap={4} wrap="nowrap" justify="space-between">
                <Button
                  variant="subtle"
                  size="compact-sm"
                  onClick={() => {
                    onApply(f.query);
                    setOpened(false);
                  }}
                >
                  {f.name}
                  {f.shared ? ' (shared)' : ''}
                </Button>
                {f.canEdit && (
                  <Group gap={2} wrap="nowrap">
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      aria-label={`Update ${f.name}`}
                      onClick={() => m.update.mutate({ id: f.id, query: filters })}
                    >
                      Update
                    </Button>
                    <ActionIcon
                      size="xs"
                      variant="subtle"
                      color="red"
                      aria-label={`Delete ${f.name}`}
                      onClick={() => m.remove.mutate(f.id)}
                    >
                      <Icon name="close" size={12} />
                    </ActionIcon>
                  </Group>
                )}
              </Group>
            ))}
            <Button
              size="compact-sm"
              variant="light"
              mt={4}
              onClick={() => {
                setName('');
                setShared(false);
                m.create.reset();
                setOpened(false);
                setSaving(true);
              }}
            >
              Save this view…
            </Button>
          </Stack>
        </Popover.Dropdown>
      </Popover>
      <Modal opened={saving} onClose={() => setSaving(false)} title="Save filter">
        <Stack>
          <TextInput
            label="Name"
            data-autofocus
            value={name}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setName(value);
            }}
          />
          {canShare && (
            <Checkbox
              label="Share with everyone in the project"
              checked={shared}
              onChange={(e) => setShared(e.currentTarget.checked)}
            />
          )}
          <Text size="xs" c="dimmed">
            Filters, search text and sort order are saved.
          </Text>
          <ErrorAlert error={m.create.error} />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setSaving(false)}>
              Cancel
            </Button>
            <Button
              disabled={!name.trim()}
              loading={m.create.isPending}
              onClick={() =>
                m.create.mutate(
                  { name: name.trim(), shared, query: filters },
                  { onSuccess: () => setSaving(false) },
                )
              }
            >
              Save
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}

/** Dışa aktarma: seçilenler ya da süzülmüş liste */
export function ExportModal({
  projectId,
  opened,
  onClose,
  ids,
  query,
  total,
}: {
  projectId: string;
  opened: boolean;
  onClose: () => void;
  /** Seçilen Issue'lar; boşsa süzülmüş listenin tamamı */
  ids: string[];
  query: Filters;
  total: number;
}) {
  const exp = useIssueExport(projectId);
  const [title, setTitle] = useState('Issue report');
  const [format, setFormat] = useState<'xlsx' | 'pdf' | 'bcf'>('xlsx');
  const [bcfVersion, setBcfVersion] = useState<'2.1' | '3.0'>('2.1');
  const [layout, setLayout] = useState<'summary' | 'detail'>('summary');
  const [options, setOptions] = useState({
    cover: true,
    customFields: true,
    comments: true,
    photos: true,
  });
  const detail = format === 'pdf' && layout === 'detail';
  const limit =
    format === 'bcf'
      ? BCF_EXPORT_LIMIT
      : format === 'xlsx'
        ? ISSUE_EXPORT_LIMITS.xlsx
        : detail
          ? ISSUE_EXPORT_LIMITS.pdfDetail
          : ISSUE_EXPORT_LIMITS.pdfSummary;
  const count = ids.length || total;
  const option = (key: keyof typeof options, label: string) => (
    <Checkbox
      label={label}
      checked={options[key]}
      onChange={(e) => {
        const on = e.currentTarget.checked;
        setOptions((o) => ({ ...o, [key]: on }));
      }}
    />
  );
  return (
    <Modal opened={opened} onClose={onClose} title="Export issues">
      <Stack>
        <Text size="sm">
          {ids.length ? issueCount(ids.length, 'selected') : issueCount(total, 'in the list')} will
          be exported.
          {count > limit && ` Only the first ${limit} are included (format limit).`}
        </Text>
        <TextInput
          label="Report title"
          value={title}
          onChange={(e) => {
            const value = e.currentTarget.value;
            setTitle(value);
          }}
        />
        <SegmentedControl
          aria-label="Format"
          data={[
            { value: 'xlsx', label: 'Excel (XLSX)' },
            { value: 'pdf', label: 'PDF' },
            { value: 'bcf', label: 'BCF' },
          ]}
          value={format}
          onChange={(v) => setFormat(v as 'xlsx' | 'pdf' | 'bcf')}
        />
        {format === 'bcf' && (
          <>
            <SegmentedControl
              aria-label="BCF version"
              data={[
                { value: '2.1', label: 'BCF 2.1 (Revit, Forma)' },
                { value: '3.0', label: 'BCF 3.0' },
              ]}
              value={bcfVersion}
              onChange={(v) => setBcfVersion(v as '2.1' | '3.0')}
            />
            <Text size="xs" c="dimmed">
              Issues placed in a model are exported with their camera and selected element; others
              with their details only. Comments and attachments are included.
            </Text>
          </>
        )}
        {format === 'pdf' && (
          <SegmentedControl
            aria-label="Report type"
            data={[
              { value: 'summary', label: 'Summary' },
              { value: 'detail', label: 'Detailed' },
            ]}
            value={layout}
            onChange={(v) => setLayout(v as 'summary' | 'detail')}
          />
        )}
        {format === 'pdf' && option('cover', 'Cover page')}
        {(format === 'xlsx' || detail) && option('customFields', 'Custom fields')}
        {detail && option('comments', 'Comments')}
        {detail && option('photos', 'Photos')}
        <ErrorAlert error={exp.error} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={exp.isPending}
            disabled={!title.trim()}
            onClick={() => {
              const input: IssueExportInput = {
                format,
                layout: format === 'pdf' ? layout : 'summary',
                bcfVersion,
                title: title.trim(),
                options,
                ...(ids.length ? { ids } : { query }),
              };
              exp.mutate(input, { onSuccess: onClose });
            }}
          >
            Download report
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
