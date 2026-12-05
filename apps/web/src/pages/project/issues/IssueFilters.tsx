import {
  BCF_EXPORT_LIMIT,
  ISSUE_EXPORT_LIMITS,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  ISSUE_STATUSES,
  ISSUE_STATUS_LABELS,
  isListKind,
  type IssueExportInput,
} from '@cde/shared';
import {
  ActionIcon,
  Button,
  Checkbox,
  Chip,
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
import { usePrincipalOptions } from './principals.js';

/** Liste sorgusu: adres dizgileri (`IssueListQuery`); boş değer anahtarı kaldırır */
export type Filters = Record<string, string>;

export const csvOf = (f: Filters, key: string) => (f[key] ? f[key].split(',') : []);
export function withValue(f: Filters, key: string, value: string | string[] | null): Filters {
  const v = Array.isArray(value) ? value.join(',') : (value ?? '');
  const rest = Object.fromEntries(Object.entries(f).filter(([k]) => k !== key));
  return v ? { ...rest, [key]: v } : rest;
}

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
  { value: 'none', label: 'Yok' },
  ...ISSUE_PRIORITIES.map((value) => ({ value, label: ISSUE_PRIORITY_LABELS[value] })),
];

/** Hızlı süzgeçler (Forma: Quick filters): tek tıkla açılıp kapanan etiketler */
export function QuickFilters({
  filters,
  onChange,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
}) {
  const flag = (key: string, label: string) => (
    <Chip
      size="xs"
      checked={filters[key] === 'true'}
      onChange={(on) => onChange(withValue(filters, key, on ? 'true' : null))}
    >
      {label}
    </Chip>
  );
  return (
    <Group gap={6} aria-label="Hızlı süzgeçler">
      {flag('assignedToMe', 'Bana atananlar')}
      {flag('createdByMe', 'Oluşturduklarım')}
      {flag('overdue', 'Termini geçmiş')}
      <Chip
        size="xs"
        checked={filters.status === OPEN_STATUSES}
        onChange={(on) => onChange(withValue(filters, 'status', on ? OPEN_STATUSES : null))}
      >
        Kapalılar hariç
      </Chip>
    </Group>
  );
}

/** Ayrıntılı süzgeç paneli (Forma: Filter flyout) */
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
    <Drawer opened={opened} onClose={onClose} position="right" title="Süzgeçler">
      <Stack gap="sm">
        <MultiSelect label="Durum" data={STATUS_OPTIONS} {...multi('status')} />
        <MultiSelect
          label="Tip"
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
          label="Atanan"
          data={[{ group: 'Genel', items: [{ value: 'none', label: 'Atanmamış' }] }, ...principals]}
          {...multi('assignee')}
        />
        <MultiSelect
          label="Oluşturan"
          data={(members.data ?? []).map((m) => ({ value: m.userId, label: m.name ?? m.username }))}
          {...multi('createdBy')}
        />
        <MultiSelect label="Öncelik" data={PRIORITY_OPTIONS} {...multi('priority')} />
        <MultiSelect
          label="Kök neden"
          data={(config.data?.rootCauses ?? []).map((c) => ({
            group: c.name,
            items: c.causes.map((x) => ({ value: x.id, label: x.name })),
          }))}
          {...multi('rootCauseIds')}
        />
        <MultiSelect
          label="Konum"
          description="Alt konumlar da dahil"
          data={locationOptions(locations.data?.items ?? [])}
          {...multi('locationIds')}
        />
        <Group grow>
          {date('dueFrom', 'Termin (başlangıç)')}
          {date('dueTo', 'Termin (bitiş)')}
        </Group>
        <Group grow>
          {date('createdFrom', 'Oluşturma (başlangıç)')}
          {date('createdTo', 'Oluşturma (bitiş)')}
        </Group>
        <Select
          label="Yayım"
          data={[
            { value: 'true', label: 'Yayımlanmış' },
            { value: 'false', label: 'Taslak' },
          ]}
          value={filters.published ?? null}
          onChange={(v) => onChange(withValue(filters, 'published', v))}
          clearable
          placeholder="Tümü"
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
          <Button
            variant="subtle"
            onClick={() =>
              onChange(
                Object.fromEntries(Object.entries(filters).filter(([k]) => VIEW_KEYS.includes(k))),
              )
            }
          >
            Tümünü temizle
          </Button>
          <Button onClick={onClose}>Uygula</Button>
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

/** Kayıtlı süzgeçler (Forma: Saved filters): uygula, kaydet, güncelle, sil */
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
          <Button variant="default" onClick={() => setOpened((o) => !o)}>
            Kayıtlı süzgeçler
          </Button>
        </Popover.Target>
        <Popover.Dropdown>
          <Stack gap={4} data-testid="saved-filters">
            <ErrorAlert error={list.error ?? m.update.error ?? m.remove.error} />
            {(list.data ?? []).length === 0 && (
              <Text size="sm" c="dimmed">
                Kayıtlı süzgeç yok.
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
                  {f.shared ? ' (paylaşılan)' : ''}
                </Button>
                {f.canEdit && (
                  <Group gap={2} wrap="nowrap">
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      aria-label={`${f.name} süzgecini güncelle`}
                      onClick={() => m.update.mutate({ id: f.id, query: filters })}
                    >
                      Güncelle
                    </Button>
                    <ActionIcon
                      size="xs"
                      variant="subtle"
                      color="red"
                      aria-label={`${f.name} süzgecini sil`}
                      onClick={() => m.remove.mutate(f.id)}
                    >
                      ×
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
              Bu görünümü kaydet…
            </Button>
          </Stack>
        </Popover.Dropdown>
      </Popover>
      <Modal opened={saving} onClose={() => setSaving(false)} title="Süzgeci kaydet">
        <Stack>
          <TextInput
            label="Ad"
            data-autofocus
            value={name}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setName(value);
            }}
          />
          {canShare && (
            <Checkbox
              label="Projedeki herkesle paylaş"
              checked={shared}
              onChange={(e) => setShared(e.currentTarget.checked)}
            />
          )}
          <Text size="xs" c="dimmed">
            Süzgeçler, arama metni ve sıralama kaydedilir.
          </Text>
          <ErrorAlert error={m.create.error} />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setSaving(false)}>
              Vazgeç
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
              Kaydet
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}

/** Dışa aktarma (Forma: Export report): seçilenler ya da süzülmüş liste */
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
  const [title, setTitle] = useState('Issue raporu');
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
    <Modal opened={opened} onClose={onClose} title="Dışa aktar">
      <Stack>
        <Text size="sm">
          {ids.length ? `Seçilen ${ids.length} Issue` : `Listedeki ${total} Issue`} rapora alınır.
          {count > limit && ` İlk ${limit} Issue alınır (biçim sınırı).`}
        </Text>
        <TextInput
          label="Rapor başlığı"
          value={title}
          onChange={(e) => {
            const value = e.currentTarget.value;
            setTitle(value);
          }}
        />
        <SegmentedControl
          aria-label="Biçim"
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
              aria-label="BCF sürümü"
              data={[
                { value: '2.1', label: 'BCF 2.1 (Revit, Forma)' },
                { value: '3.0', label: 'BCF 3.0' },
              ]}
              value={bcfVersion}
              onChange={(v) => setBcfVersion(v as '2.1' | '3.0')}
            />
            <Text size="xs" c="dimmed">
              Modele yerleştirilmiş Issue'lar kamera ve seçili elemanla, diğerleri yalnızca
              bilgileriyle aktarılır. Yorumlar ve ekler dosyaya eklenir.
            </Text>
          </>
        )}
        {format === 'pdf' && (
          <SegmentedControl
            aria-label="Rapor türü"
            data={[
              { value: 'summary', label: 'Özet' },
              { value: 'detail', label: 'Ayrıntılı' },
            ]}
            value={layout}
            onChange={(v) => setLayout(v as 'summary' | 'detail')}
          />
        )}
        {format === 'pdf' && option('cover', 'Kapak sayfası')}
        {(format === 'xlsx' || detail) && option('customFields', 'Özel alanlar')}
        {detail && option('comments', 'Yorumlar')}
        {detail && option('photos', 'Fotoğraflar')}
        <ErrorAlert error={exp.error} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Vazgeç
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
            Raporu indir
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
