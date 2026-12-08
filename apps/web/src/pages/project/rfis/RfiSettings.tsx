import {
  CUSTOM_FIELD_KIND_LABELS,
  CUSTOM_FIELD_KINDS,
  isListKind,
  RFI_FIELD_LABELS,
  RFI_STANDARD_FIELDS,
  type CustomField,
  type CustomFieldKind,
  RFI_LIMITS,
  RFI_WORKFLOW_LABELS,
  RFI_WORKFLOWS,
  type PrincipalRef,
  type RfiConfig,
  type RfiType,
  type RfiWorkflow,
} from '@cde/shared';
import {
  Badge,
  Button,
  Checkbox,
  Group,
  Modal,
  MultiSelect,
  NumberInput,
  Select,
  SimpleGrid,
  Skeleton,
  Stack,
  Switch,
  Table,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { useState } from 'react';
import { useMembers, useRfiConfig, useRfiSettingsMutations } from '../../../api/hooks.js';
import { ErrorAlert } from '../../../components/ErrorAlert.js';
import { fromRef, toRef, usePrincipalOptions } from '../issues/principals.js';

type Watcher = Exclude<PrincipalRef, { principalType: 'all' }>;

const SETTING_LABELS: { key: keyof RfiConfig['settings']; label: string; help: string }[] = [
  {
    key: 'openVisibleToReviewers',
    label: "Açık RFI'lar inceleyenlere görünür",
    help: "Kapalı olduğunda açık RFI'yı yalnızca ilgililer ve yöneticiler görür.",
  },
  {
    key: 'closedVisibleToAll',
    label: "Kapalı RFI'lar herkese görünür",
    help: "RFI aracında yetkisi olan herkes kapanmış RFI'ları görür.",
  },
  {
    key: 'reopenClosed',
    label: 'Kapalı RFI yeniden açılabilir',
    help: "Yönetici kapalı RFI'yı kapanmadan önceki durumuna döndürebilir.",
  },
  {
    key: 'editOfficialResponse',
    label: 'Resmi yanıt düzenlenebilir',
    help: 'Kapalıyken yönetici resmi yanıtı yalnızca yanıtlardan seçer.',
  },
];

/** Proje ayarları › RFI (3.1c): genel ayarlar ve tipler (iş akışı, varsayılan kişiler, termin) */
export function RfiSettings({ projectId }: { projectId: string }) {
  const config = useRfiConfig(projectId);
  const m = useRfiSettingsMutations(projectId);
  const members = useMembers(projectId);
  const [editing, setEditing] = useState<RfiType | 'new' | null>(null);
  const name = (id: string | null) =>
    id ? (members.data?.find((x) => x.userId === id)?.name ?? '—') : '—';

  if (config.isPending) return <Skeleton h={120} />;
  if (!config.data) return <ErrorAlert error={config.error} />;
  const { settings, types } = config.data;

  return (
    <Stack>
      <Stack gap="xs" component="section" aria-label="RFI genel ayarları">
        <ErrorAlert error={m.settings.error} />
        {SETTING_LABELS.map((s) => (
          <Switch
            key={s.key}
            label={s.label}
            description={s.help}
            checked={settings[s.key]}
            onChange={(e) => {
              const on = e.currentTarget.checked;
              m.settings.mutate({ [s.key]: on });
            }}
          />
        ))}
      </Stack>
      <Text fw={600} mt="sm">
        RFI özel alanları
      </Text>
      <Text size="sm" c="dimmed">
        Alanlar proje düzeyindedir; tipe eklenince o tipteki RFI formunda görünür. Kullanılan alan
        silinmez, pasife alınır.
      </Text>
      <RfiCustomFields projectId={projectId} fields={config.data.customFields} />
      <Group justify="space-between" mt="sm">
        <Text fw={600}>RFI tipleri</Text>
        <Button size="xs" onClick={() => setEditing('new')}>
          Yeni tip
        </Button>
      </Group>
      <Table data-testid="rfi-types">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Ad</Table.Th>
            <Table.Th>İş akışı</Table.Th>
            <Table.Th>Varsayılan yönetici</Table.Th>
            <Table.Th>Termin</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {types.map((t) => (
            <Table.Tr key={t.id} data-testid={`rfi-type-${t.name}`} opacity={t.active ? 1 : 0.55}>
              <Table.Td>
                <Group gap={6}>
                  {t.name}
                  {t.isDefault && (
                    <Badge size="xs" variant="light" tt="none">
                      Varsayılan
                    </Badge>
                  )}
                  {!t.active && (
                    <Badge size="xs" color="gray" variant="light" tt="none">
                      Pasif
                    </Badge>
                  )}
                </Group>
              </Table.Td>
              <Table.Td>{RFI_WORKFLOW_LABELS[t.workflow]}</Table.Td>
              <Table.Td>{name(t.defaults.managerId)}</Table.Td>
              <Table.Td>{t.defaults.dueDays != null ? `${t.defaults.dueDays} gün` : '—'}</Table.Td>
              <Table.Td>
                <Button
                  size="compact-xs"
                  variant="subtle"
                  aria-label={`${t.name} tipini düzenle`}
                  onClick={() => setEditing(t)}
                >
                  Düzenle
                </Button>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {editing && (
        <TypeModal
          projectId={projectId}
          type={editing === 'new' ? null : editing}
          customFields={config.data.customFields}
          onClose={() => setEditing(null)}
        />
      )}
    </Stack>
  );
}

interface TypeValues {
  name: string;
  workflow: RfiWorkflow;
  active: boolean;
  isDefault: boolean;
  managerId: string | null;
  coordinatorId: string | null;
  reviewers: string[];
  optionalReviewers: string[];
  watchers: Watcher[];
  dueDays: number | null;
  required: string[];
  custom: string[];
}

/** Form değerlerinden API gövdesi (koordinatör yalnızca koordinatörlü akışta) */
export function typeBody(v: TypeValues) {
  return {
    name: v.name.trim(),
    workflow: v.workflow,
    active: v.active,
    isDefault: v.isDefault,
    defaults: {
      managerId: v.managerId,
      coordinatorId: v.workflow === 'coordinator' ? v.coordinatorId : null,
      reviewers: v.reviewers,
      optionalReviewers: v.optionalReviewers,
      watchers: v.watchers,
      dueDays: v.dueDays,
    },
    // Tipten çıkarılan özel alan zorunlu kalmaz
    fields: {
      required: v.required.filter((k) => !isCustomId(k) || v.custom.includes(k)),
      custom: v.custom,
    },
  };
}

const isCustomId = (k: string) => !(RFI_STANDARD_FIELDS as readonly string[]).includes(k);

function TypeModal({
  projectId,
  type,
  customFields,
  onClose,
}: {
  projectId: string;
  type: RfiType | null;
  customFields: CustomField[];
  onClose: () => void;
}) {
  const m = useRfiSettingsMutations(projectId);
  const members = useMembers(projectId);
  const principals = usePrincipalOptions(projectId);
  const people = (members.data ?? []).map((x) => ({
    value: x.userId,
    label: x.name ?? x.username,
  }));
  const [v, setV] = useState<TypeValues>({
    name: type?.name ?? '',
    workflow: type?.workflow ?? 'default',
    active: type?.active ?? true,
    isDefault: type?.isDefault ?? false,
    managerId: type?.defaults.managerId ?? null,
    coordinatorId: type?.defaults.coordinatorId ?? null,
    reviewers: type?.defaults.reviewers ?? [],
    optionalReviewers: type?.defaults.optionalReviewers ?? [],
    watchers: (type?.defaults.watchers ?? []) as Watcher[],
    dueDays: type?.defaults.dueDays ?? null,
    required: type?.fields.required ?? [],
    custom: type?.fields.custom ?? [],
  });
  const toggleRequired = (key: string, on: boolean) =>
    setV((p) => ({
      ...p,
      required: on ? [...p.required, key] : p.required.filter((k) => k !== key),
    }));
  const set = <K extends keyof TypeValues>(k: K, value: TypeValues[K]) =>
    setV((p) => ({ ...p, [k]: value }));
  const save = type ? m.updateType : m.createType;
  const submit = () => {
    const body = typeBody(v);
    if (type) m.updateType.mutate({ id: type.id, ...body }, { onSuccess: onClose });
    else m.createType.mutate(body, { onSuccess: onClose });
  };
  return (
    <Modal opened onClose={onClose} title={type ? `Tip: ${type.name}` : 'Yeni RFI tipi'} size="lg">
      <Stack>
        <TextInput
          label="Ad"
          withAsterisk
          maxLength={100}
          value={v.name}
          onChange={(e) => {
            const value = e.currentTarget.value;
            set('name', value);
          }}
        />
        <Select
          label="İş akışı"
          aria-label="İş akışı"
          data={RFI_WORKFLOWS.map((w) => ({ value: w, label: RFI_WORKFLOW_LABELS[w] }))}
          value={v.workflow}
          allowDeselect={false}
          onChange={(w) => w && set('workflow', w as RfiWorkflow)}
        />
        <Text size="xs" c="dimmed">
          İş akışı yalnızca bu tiple açılacak yeni RFI'ları etkiler. Varsayılan kişiler yeni RFI
          formunu doldurur; kişi uygun RFI seviyesinde olmalıdır.
        </Text>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <Select
            label="Varsayılan RFI yöneticisi"
            aria-label="Varsayılan RFI yöneticisi"
            data={people}
            value={v.managerId}
            onChange={(id) => set('managerId', id)}
            searchable
            clearable
          />
          {v.workflow === 'coordinator' && (
            <Select
              label="Varsayılan koordinatör"
              aria-label="Varsayılan koordinatör"
              data={people}
              value={v.coordinatorId}
              onChange={(id) => set('coordinatorId', id)}
              searchable
              clearable
            />
          )}
          <MultiSelect
            label="Varsayılan inceleyenler"
            aria-label="Varsayılan inceleyenler"
            data={people}
            value={v.reviewers}
            onChange={(ids) => set('reviewers', ids)}
            maxValues={RFI_LIMITS.reviewers}
            searchable
          />
          <MultiSelect
            label="Varsayılan isteğe bağlı inceleyenler"
            aria-label="Varsayılan isteğe bağlı inceleyenler"
            data={people}
            value={v.optionalReviewers}
            onChange={(ids) => set('optionalReviewers', ids)}
            searchable
          />
          <MultiSelect
            label="Varsayılan izleyiciler"
            aria-label="Varsayılan izleyiciler"
            data={principals}
            value={v.watchers.map(fromRef)}
            onChange={(vals) => set('watchers', vals.map(toRef) as Watcher[])}
            searchable
          />
          <NumberInput
            label="Termin (gün)"
            description="Boş: termin yok"
            min={0}
            max={365}
            value={v.dueDays ?? ''}
            onChange={(n) => set('dueDays', typeof n === 'number' ? n : null)}
          />
        </SimpleGrid>
        <Text size="sm" fw={600}>
          Zorunlu alanlar (göndermek için)
        </Text>
        <SimpleGrid cols={{ base: 2, sm: 3 }} spacing={6} aria-label="Zorunlu standart alanlar">
          {RFI_STANDARD_FIELDS.map((f) => (
            <Checkbox
              key={f}
              size="xs"
              label={RFI_FIELD_LABELS[f]}
              checked={v.required.includes(f)}
              onChange={(e) => {
                const on = e.currentTarget.checked;
                toggleRequired(f, on);
              }}
            />
          ))}
        </SimpleGrid>
        <MultiSelect
          label="Tipteki özel alanlar"
          aria-label="Tipteki özel alanlar"
          data={customFields
            .filter((f) => f.active || v.custom.includes(f.id))
            .map((f) => ({ value: f.id, label: f.name }))}
          value={v.custom}
          onChange={(ids) => set('custom', ids)}
          placeholder={customFields.length ? 'Seçin' : 'Önce özel alan ekleyin'}
          searchable
        />
        {v.custom.map((id) => {
          const f = customFields.find((x) => x.id === id);
          return f ? (
            <Checkbox
              key={id}
              size="xs"
              label={`${f.name} zorunlu`}
              checked={v.required.includes(id)}
              onChange={(e) => {
                const on = e.currentTarget.checked;
                toggleRequired(id, on);
              }}
            />
          ) : null;
        })}
        <Group>
          <Checkbox
            label="Etkin"
            checked={v.active}
            disabled={type?.isDefault}
            onChange={(e) => {
              const on = e.currentTarget.checked;
              set('active', on);
            }}
          />
          <Checkbox
            label="Proje varsayılanı"
            checked={v.isDefault}
            disabled={type?.isDefault}
            onChange={(e) => {
              const on = e.currentTarget.checked;
              setV((p) => ({ ...p, isDefault: on, active: on ? true : p.active }));
            }}
          />
        </Group>
        {type?.isDefault && (
          <Text size="xs" c="dimmed">
            Varsayılan tip pasife alınamaz; başka bir tipi varsayılan yapın.
          </Text>
        )}
        <ErrorAlert error={save.error} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Vazgeç
          </Button>
          <Button disabled={!v.name.trim()} loading={save.isPending} onClick={submit}>
            Kaydet
          </Button>
        </Group>
      </Stack>
    </Modal>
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

/** RFI özel alanları: ekleme, etkinlik, liste seçenekleri (silinmez) */
function RfiCustomFields({ projectId, fields }: { projectId: string; fields: CustomField[] }) {
  const m = useRfiSettingsMutations(projectId);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CustomFieldKind>('text');
  const [options, setOptions] = useState('');
  return (
    <Stack gap="xs" component="section" aria-label="RFI özel alanları">
      <ErrorAlert error={m.createField.error ?? m.updateField.error} />
      {fields.length > 0 && (
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Ad</Table.Th>
              <Table.Th>Tür</Table.Th>
              <Table.Th>Seçenekler</Table.Th>
              <Table.Th>Etkin</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {fields.map((f) => (
              <Table.Tr key={f.id} data-testid={`rfi-field-${f.name}`}>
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
                      m.updateField.mutate({ id: f.id, active });
                    }}
                  />
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      <Group align="flex-start">
        <TextInput
          aria-label="Yeni RFI alanı adı"
          placeholder="Alan adı"
          value={name}
          onChange={(e) => {
            const value = e.currentTarget.value;
            setName(value);
          }}
          w={200}
        />
        <Select
          aria-label="Yeni RFI alanı türü"
          data={KIND_OPTIONS}
          value={kind}
          allowDeselect={false}
          onChange={(k) => k && setKind(k as CustomFieldKind)}
          w={150}
        />
        {isListKind(kind) && (
          <Textarea
            aria-label="RFI alanı seçenekleri"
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
          loading={m.createField.isPending}
          onClick={() =>
            m.createField.mutate(
              { name: name.trim(), kind, options: isListKind(kind) ? parseOptions(options) : [] },
              {
                onSuccess: () => {
                  setName('');
                  setOptions('');
                },
              },
            )
          }
        >
          RFI alanı ekle
        </Button>
      </Group>
    </Stack>
  );
}
