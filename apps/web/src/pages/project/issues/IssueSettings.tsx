import {
  ALWAYS_ACTIVE_STATUSES,
  CUSTOM_FIELD_KIND_LABELS,
  CUSTOM_FIELD_KINDS,
  ISSUE_FIELD_LABELS,
  ISSUE_STANDARD_FIELDS,
  ISSUE_STATUS_LABELS,
  ISSUE_STATUSES,
  isListKind,
  type CustomFieldKind,
  type IssueStatus,
  type IssueTemplate,
  type IssueType,
  type IssueTypeFields,
} from '@cde/shared';
import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  Modal,
  Select,
  Skeleton,
  Stack,
  Switch,
  Table,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { useState } from 'react';
import {
  useIssueConfig,
  useIssueConfigMutations,
  useIssueTypeMutations,
} from '../../../api/hooks.js';
import { ErrorAlert } from '../../../components/ErrorAlert.js';
import { filledCustom, IssueForm, templateValues } from './IssueForm.js';

/** Durumların etkinliği (Forma: Issue Statuses). Taslak, Açık, Kapalı her zaman etkin */
export function IssueStatusSettings({ projectId }: { projectId: string }) {
  const config = useIssueConfig(projectId);
  const m = useIssueConfigMutations(projectId);
  const active = config.data?.activeStatuses ?? [];
  return (
    <Stack gap="xs" aria-label="Issue durumları">
      <ErrorAlert error={config.error ?? m.setStatuses.error} />
      {config.isPending && <Skeleton h={30} />}
      {config.data && (
        <Group gap="md">
          {ISSUE_STATUSES.map((s) => {
            const fixed = (ALWAYS_ACTIVE_STATUSES as readonly IssueStatus[]).includes(s);
            return (
              <Switch
                key={s}
                size="xs"
                label={ISSUE_STATUS_LABELS[s]}
                aria-label={`${ISSUE_STATUS_LABELS[s]} durumu etkin`}
                checked={active.includes(s)}
                disabled={fixed}
                onChange={(e) => {
                  const on = e.currentTarget.checked;
                  // Sıra sabit listedeki sıradır
                  const next = ISSUE_STATUSES.filter((x) => (x === s ? on : active.includes(x)));
                  m.setStatuses.mutate(next);
                }}
              />
            );
          })}
        </Group>
      )}
    </Stack>
  );
}

/** Kök neden kategorileri ve nedenleri: ekle, etkinleştir/pasife al, kullanılmıyorsa sil */
export function RootCauseSettings({ projectId }: { projectId: string }) {
  const config = useIssueConfig(projectId);
  const m = useIssueConfigMutations(projectId);
  const [category, setCategory] = useState('');
  const [cause, setCause] = useState<Record<string, string>>({});
  const error =
    config.error ??
    m.addRootCauseCategory.error ??
    m.addRootCause.error ??
    m.updateRootCause.error ??
    m.removeRootCause.error;
  return (
    <Stack aria-label="Kök nedenler">
      <ErrorAlert error={error} />
      {config.isPending && <Skeleton h={80} />}
      {config.data?.rootCauses.map((c) => (
        <Stack key={c.id} gap={4} data-testid={`root-cause-category-${c.name}`}>
          <Group gap="xs">
            <Text fw={600}>{c.name}</Text>
            <Switch
              size="xs"
              aria-label={`${c.name} kök neden kategorisi etkin`}
              checked={c.active}
              onChange={(e) => {
                const active = e.currentTarget.checked;
                m.updateRootCause.mutate({ kind: 'category', id: c.id, active });
              }}
            />
            <DeleteButton
              label={`${c.name} kategorisini sil`}
              onClick={() => m.removeRootCause.mutate({ kind: 'category', id: c.id })}
            />
          </Group>
          <Group gap="xs" ml="md">
            {c.causes.map((x) => (
              <Group key={x.id} gap={2}>
                <Switch
                  size="xs"
                  label={x.name}
                  aria-label={`${x.name} kök nedeni etkin`}
                  checked={x.active}
                  onChange={(e) => {
                    const active = e.currentTarget.checked;
                    m.updateRootCause.mutate({ kind: 'cause', id: x.id, active });
                  }}
                />
                <DeleteButton
                  label={`${x.name} kök nedenini sil`}
                  onClick={() => m.removeRootCause.mutate({ kind: 'cause', id: x.id })}
                />
              </Group>
            ))}
            <TextInput
              size="xs"
              aria-label={`${c.name} için yeni kök neden`}
              placeholder="Yeni kök neden"
              value={cause[c.id] ?? ''}
              onChange={(e) => {
                const value = e.currentTarget.value;
                setCause((old) => ({ ...old, [c.id]: value }));
              }}
              w={180}
            />
            <Button
              size="compact-xs"
              variant="default"
              disabled={!cause[c.id]?.trim()}
              onClick={() =>
                m.addRootCause.mutate(
                  { categoryId: c.id, name: (cause[c.id] ?? '').trim() },
                  { onSuccess: () => setCause((old) => ({ ...old, [c.id]: '' })) },
                )
              }
            >
              Neden ekle
            </Button>
          </Group>
        </Stack>
      ))}
      <Group>
        <TextInput
          aria-label="Yeni kök neden kategorisi"
          placeholder="Yeni kök neden kategorisi"
          value={category}
          onChange={(e) => {
            const value = e.currentTarget.value;
            setCategory(value);
          }}
          w={220}
        />
        <Button
          variant="default"
          disabled={!category.trim()}
          loading={m.addRootCauseCategory.isPending}
          onClick={() =>
            m.addRootCauseCategory.mutate(category.trim(), { onSuccess: () => setCategory('') })
          }
        >
          Kök neden kategorisi ekle
        </Button>
      </Group>
    </Stack>
  );
}

const KIND_OPTIONS = CUSTOM_FIELD_KINDS.map((value) => ({
  value,
  label: CUSTOM_FIELD_KIND_LABELS[value],
}));
/** Satır başına bir seçenek; boşlar atılır */
const parseOptions = (text: string) =>
  text
    .split('\n')
    .map((o) => o.trim())
    .filter(Boolean);

/** Özel alanlar (Forma: Custom Attributes): proje düzeyinde; tiplere "Alanlar"dan eklenir */
export function CustomFieldSettings({ projectId }: { projectId: string }) {
  const config = useIssueConfig(projectId);
  const m = useIssueConfigMutations(projectId);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CustomFieldKind>('text');
  const [options, setOptions] = useState('');
  const error =
    config.error ??
    m.addCustomField.error ??
    m.updateCustomField.error ??
    m.removeCustomField.error;
  const fields = config.data?.customFields ?? [];
  return (
    <Stack aria-label="Özel alanlar">
      <ErrorAlert error={error} />
      {fields.length > 0 && (
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Ad</Table.Th>
              <Table.Th>Tür</Table.Th>
              <Table.Th>Seçenekler</Table.Th>
              <Table.Th>Etkin</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {fields.map((f) => (
              <Table.Tr key={f.id} data-testid={`custom-field-${f.name}`}>
                <Table.Td>{f.name}</Table.Td>
                <Table.Td>{CUSTOM_FIELD_KIND_LABELS[f.kind]}</Table.Td>
                <Table.Td>{f.options.join(', ') || '—'}</Table.Td>
                <Table.Td>
                  <Switch
                    size="xs"
                    aria-label={`${f.name} alanı etkin`}
                    checked={f.active}
                    onChange={(e) => {
                      const active = e.currentTarget.checked;
                      m.updateCustomField.mutate({ id: f.id, active });
                    }}
                  />
                </Table.Td>
                <Table.Td>
                  <DeleteButton
                    label={`${f.name} alanını sil`}
                    onClick={() => m.removeCustomField.mutate(f.id)}
                  />
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      <Group align="flex-start">
        <TextInput
          aria-label="Yeni alan adı"
          placeholder="Alan adı"
          value={name}
          onChange={(e) => {
            const value = e.currentTarget.value;
            setName(value);
          }}
          w={200}
        />
        <Select
          aria-label="Yeni alan türü"
          data={KIND_OPTIONS}
          value={kind}
          allowDeselect={false}
          onChange={(k) => k && setKind(k as CustomFieldKind)}
          w={150}
        />
        {isListKind(kind) && (
          <Textarea
            aria-label="Seçenekler"
            placeholder="Her satıra bir seçenek"
            autosize
            minRows={2}
            value={options}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setOptions(value);
            }}
            w={220}
          />
        )}
        <Button
          variant="default"
          disabled={!name.trim() || (isListKind(kind) && parseOptions(options).length === 0)}
          loading={m.addCustomField.isPending}
          onClick={() =>
            m.addCustomField.mutate(
              {
                name: name.trim(),
                kind,
                options: isListKind(kind) ? parseOptions(options) : [],
              },
              {
                onSuccess: () => {
                  setName('');
                  setOptions('');
                },
              },
            )
          }
        >
          Alan ekle
        </Button>
      </Group>
    </Stack>
  );
}

function DeleteButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <ActionIcon size="xs" variant="subtle" color="red" aria-label={label} onClick={onClick}>
      ×
    </ActionIcon>
  );
}

/**
 * Tip başına alan yönetimi (Forma: Manage Fields in Issue Types): standart alanları zorunlu/gizli
 * yapar, özel alanları tipe ekler. Gizli alan zorunlu olamaz.
 */
export function TypeFieldsModal({
  projectId,
  type,
  onClose,
}: {
  projectId: string;
  type: IssueType | null;
  onClose: () => void;
}) {
  return (
    <Modal
      opened={type !== null}
      onClose={onClose}
      title={`Alanlar: ${type?.name ?? ''}`}
      size="lg"
    >
      {type && <TypeFieldsForm key={type.id} projectId={projectId} type={type} onClose={onClose} />}
    </Modal>
  );
}

function TypeFieldsForm({
  projectId,
  type,
  onClose,
}: {
  projectId: string;
  type: IssueType;
  onClose: () => void;
}) {
  const config = useIssueConfig(projectId);
  const m = useIssueTypeMutations(projectId);
  const [f, setF] = useState<IssueTypeFields>(type.fields);
  const toggle = (list: 'required' | 'hidden' | 'custom', key: string, on: boolean) =>
    setF((old) => {
      const next = {
        ...old,
        [list]: on ? [...old[list], key] : old[list].filter((k) => k !== key),
      };
      // Gizlenen ya da tipten çıkarılan alan zorunlu olmaz
      if (on && list === 'hidden') next.required = next.required.filter((k) => k !== key);
      if (!on && list === 'custom') next.required = next.required.filter((k) => k !== key);
      return next as IssueTypeFields;
    });
  const custom = (config.data?.customFields ?? []).filter(
    (c) => c.active || f.custom.includes(c.id),
  );
  return (
    <Stack>
      <ErrorAlert error={m.update.error} />
      <Table>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Alan</Table.Th>
            <Table.Th>Zorunlu</Table.Th>
            <Table.Th>Gizli</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {ISSUE_STANDARD_FIELDS.map((k) => (
            <Table.Tr key={k}>
              <Table.Td>{ISSUE_FIELD_LABELS[k]}</Table.Td>
              <Table.Td>
                <Checkbox
                  aria-label={`${ISSUE_FIELD_LABELS[k]} zorunlu`}
                  checked={f.required.includes(k)}
                  disabled={f.hidden.includes(k)}
                  onChange={(e) => toggle('required', k, e.currentTarget.checked)}
                />
              </Table.Td>
              <Table.Td>
                <Checkbox
                  aria-label={`${ISSUE_FIELD_LABELS[k]} gizli`}
                  checked={f.hidden.includes(k)}
                  onChange={(e) => toggle('hidden', k, e.currentTarget.checked)}
                />
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Text fw={600} size="sm">
        Özel alanlar
      </Text>
      {custom.length === 0 && (
        <Text size="sm" c="dimmed">
          Projede özel alan yok; "Özel alanlar" bölümünden ekleyin.
        </Text>
      )}
      {custom.map((c) => (
        <Group key={c.id} gap="lg">
          <Checkbox
            label={`${c.name} (${CUSTOM_FIELD_KIND_LABELS[c.kind]})`}
            aria-label={`${c.name} bu tipte`}
            checked={f.custom.includes(c.id)}
            onChange={(e) => toggle('custom', c.id, e.currentTarget.checked)}
          />
          <Checkbox
            label="Zorunlu"
            aria-label={`${c.name} zorunlu`}
            checked={f.required.includes(c.id)}
            disabled={!f.custom.includes(c.id)}
            onChange={(e) => toggle('required', c.id, e.currentTarget.checked)}
          />
        </Group>
      ))}
      <Group justify="flex-end">
        <Button variant="default" onClick={onClose}>
          Vazgeç
        </Button>
        <Button
          loading={m.update.isPending}
          onClick={() =>
            m.update.mutate({ kind: 'type', id: type.id, fields: f }, { onSuccess: onClose })
          }
        >
          Kaydet
        </Button>
      </Group>
    </Stack>
  );
}

/** Şablonlar (Forma: Issue Templates): etkin olanlar "Yeni Issue"da seçilir */
export function IssueTemplateSettings({ projectId }: { projectId: string }) {
  const config = useIssueConfig(projectId);
  const m = useIssueConfigMutations(projectId);
  /** Açık düzenleyici: yeni, var olanı düzenleme ya da çoğaltma */
  const [editing, setEditing] = useState<{ template?: IssueTemplate; copy?: boolean } | null>(null);
  const typeName = (id: string) =>
    config.data?.categories.flatMap((c) => c.types).find((t) => t.id === id)?.name ?? '—';
  const templates = config.data?.templates ?? [];
  const t = editing?.template;
  const save = editing && !editing.copy && t ? m.updateTemplate : m.addTemplate;
  return (
    <Stack aria-label="Issue şablonları">
      <ErrorAlert
        error={
          m.updateTemplate.error ?? m.removeTemplate.error ?? (editing ? null : m.addTemplate.error)
        }
      />
      {templates.length > 0 && (
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Ad</Table.Th>
              <Table.Th>Tip</Table.Th>
              <Table.Th>Etkin</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {templates.map((x) => (
              <Table.Tr key={x.id} data-testid={`issue-template-${x.name}`}>
                <Table.Td>{x.name}</Table.Td>
                <Table.Td>{typeName(x.typeId)}</Table.Td>
                <Table.Td>
                  <Switch
                    size="xs"
                    aria-label={`${x.name} şablonu etkin`}
                    checked={x.active}
                    onChange={(e) => {
                      const active = e.currentTarget.checked;
                      m.updateTemplate.mutate({ id: x.id, active });
                    }}
                  />
                </Table.Td>
                <Table.Td>
                  <Group gap={4} wrap="nowrap">
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      onClick={() => setEditing({ template: x })}
                    >
                      Düzenle
                    </Button>
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      onClick={() => setEditing({ template: x, copy: true })}
                    >
                      Çoğalt
                    </Button>
                    <DeleteButton
                      label={`${x.name} şablonunu sil`}
                      onClick={() => m.removeTemplate.mutate(x.id)}
                    />
                  </Group>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      <Group>
        <Button variant="default" onClick={() => setEditing({})}>
          Şablon oluştur
        </Button>
      </Group>
      <Modal
        opened={editing !== null}
        onClose={() => setEditing(null)}
        title={t && !editing?.copy ? `Şablon: ${t.name}` : 'Yeni şablon'}
        size="lg"
      >
        {editing && (
          <IssueForm
            key={`${t?.id ?? 'new'}-${editing.copy ? 'copy' : ''}`}
            projectId={projectId}
            mode="template"
            initial={t && templateValues(t)}
            initialName={t ? (editing.copy ? `${t.name} (kopya)` : t.name) : ''}
            pending={save.isPending}
            error={save.error}
            onCancel={() => setEditing(null)}
            onSubmit={(v, _draft, name) => {
              const body = {
                name,
                title: v.title.trim(),
                description: v.description.trim(),
                typeId: v.typeId,
                priority: v.priority,
                assignee: v.assignee,
                watchers: v.watchers,
                locationDetail: v.locationDetail.trim(),
                rootCauseId: v.rootCauseId,
                custom: filledCustom(v.custom),
              };
              const done = { onSuccess: () => setEditing(null) };
              if (t && !editing.copy) m.updateTemplate.mutate({ id: t.id, ...body }, done);
              else m.addTemplate.mutate(body, done);
            }}
          />
        )}
      </Modal>
    </Stack>
  );
}

/**
 * Tipe göre görünürlük (Forma: Issue Visibility by Type): bir yetki girdisinin görebildiği
 * kategori/tipler. "Tüm tipler" yeni eklenen tipleri de kapsar; seçim yapılırsa yeni tip görünmez.
 */
export function TypeVisibilityModal({
  projectId,
  target,
  onClose,
  onSave,
  pending,
}: {
  projectId: string;
  target: { name: string; issueTypes: string[] | null } | null;
  onClose: () => void;
  onSave: (issueTypes: string[] | null) => void;
  pending: boolean;
}) {
  return (
    <Modal
      opened={target !== null}
      onClose={onClose}
      title={`Görünen Issue tipleri: ${target?.name ?? ''}`}
    >
      {target && (
        <TypeVisibilityForm
          key={target.name}
          projectId={projectId}
          initial={target.issueTypes}
          onCancel={onClose}
          onSave={onSave}
          pending={pending}
        />
      )}
    </Modal>
  );
}

function TypeVisibilityForm({
  projectId,
  initial,
  onCancel,
  onSave,
  pending,
}: {
  projectId: string;
  initial: string[] | null;
  onCancel: () => void;
  onSave: (issueTypes: string[] | null) => void;
  pending: boolean;
}) {
  const config = useIssueConfig(projectId);
  const [all, setAll] = useState(initial === null);
  const [selected, setSelected] = useState<string[]>(initial ?? []);
  const toggle = (ids: string[], on: boolean) =>
    setSelected((old) =>
      on ? [...new Set([...old, ...ids])] : old.filter((x) => !ids.includes(x)),
    );
  return (
    <Stack>
      <Checkbox
        label="Tüm tipler (yeni eklenenler dahil)"
        checked={all}
        onChange={(e) => setAll(e.currentTarget.checked)}
      />
      {!all &&
        config.data?.categories.map((c) => {
          const ids = c.types.map((t) => t.id);
          const n = ids.filter((x) => selected.includes(x)).length;
          return (
            <Stack key={c.id} gap={4}>
              <Checkbox
                label={c.name}
                aria-label={`${c.name} kategorisi görünür`}
                checked={n > 0 && n === ids.length}
                indeterminate={n > 0 && n < ids.length}
                onChange={(e) => toggle(ids, e.currentTarget.checked)}
              />
              <Group gap="md" ml="lg">
                {c.types.map((t) => (
                  <Checkbox
                    key={t.id}
                    size="xs"
                    label={t.name}
                    aria-label={`${t.name} tipi görünür`}
                    checked={selected.includes(t.id)}
                    onChange={(e) => toggle([t.id], e.currentTarget.checked)}
                  />
                ))}
              </Group>
            </Stack>
          );
        })}
      {!all && selected.length === 0 && (
        <Text size="sm" c="orange">
          Hiç tip seçilmedi: yalnızca oluşturduğu, atandığı ve izlediği Issue'ları görür; yeni Issue
          açamaz.
        </Text>
      )}
      <Group justify="flex-end">
        <Button variant="default" onClick={onCancel}>
          Vazgeç
        </Button>
        <Button loading={pending} onClick={() => onSave(all ? null : selected)}>
          Kaydet
        </Button>
      </Group>
    </Stack>
  );
}
