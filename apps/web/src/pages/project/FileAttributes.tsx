import {
  FILE_ATTRIBUTE_KIND_LABELS,
  FILE_ATTRIBUTE_KINDS,
  ISSUE_STATUS_LABELS,
  type DocumentItem,
  type EffectiveAttribute,
  type FileAttribute,
  type FileAttributeKind,
  type IssueStatus,
} from '@cde/shared';
import {
  ActionIcon,
  Badge,
  Button,
  Checkbox,
  Drawer,
  Group,
  Modal,
  Select,
  SimpleGrid,
  Skeleton,
  Stack,
  Switch,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { useState } from 'react';
import {
  useAttributeValueMutations,
  useDocumentDetails,
  useFileAttributeMutations,
  useFileAttributes,
  useFolderAttributes,
} from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { formatBytes, formatDateTime } from '../../labels.js';

/** Özniteliğin türüne göre giriş; boş değer null */
export function AttributeInput({
  attribute: a,
  value,
  onChange,
  label = true,
  disabled,
}: {
  attribute: EffectiveAttribute | FileAttribute;
  value: string | null;
  onChange: (value: string | null) => void;
  label?: boolean;
  disabled?: boolean;
}) {
  const required = 'required' in a && a.required;
  const common = {
    ...(label ? { label: a.name } : {}),
    'aria-label': a.name,
    withAsterisk: required,
    disabled: !!disabled,
    size: label ? 'sm' : 'xs',
  } as const;
  if (a.kind === 'list')
    return (
      <Select
        {...common}
        // Listeden kaldırılmış eski değer seçenek olarak kalır
        data={[...new Set([...a.options, ...(value ? [value] : [])])]}
        value={value}
        onChange={onChange}
        clearable
        placeholder="—"
      />
    );
  return (
    <TextInput
      {...common}
      type={a.kind === 'date' ? 'date' : 'text'}
      maxLength={255}
      value={value ?? ''}
      onChange={(e) => {
        const v = e.currentTarget.value;
        onChange(v === '' ? null : v);
      }}
    />
  );
}

/** Listede değer: tarih Türkçe biçimde; zorunlu ve boşsa "Eksik" */
export function AttributeValue({
  attribute: a,
  value,
}: {
  attribute: EffectiveAttribute;
  value: string | undefined;
}) {
  if (!value)
    return a.required ? (
      <Text size="sm" c="red" fw={600}>
        Eksik
      </Text>
    ) : (
      <Text size="sm" c="dimmed">
        —
      </Text>
    );
  return <Text size="sm">{a.kind === 'date' ? value.split('-').reverse().join('.') : value}</Text>;
}

// --- Proje ayarları: tanımlar ---

const KIND_OPTIONS = FILE_ATTRIBUTE_KINDS.map((value) => ({
  value,
  label: FILE_ATTRIBUTE_KIND_LABELS[value],
}));
const parseOptions = (text: string) =>
  text
    .split('\n')
    .map((o) => o.trim())
    .filter(Boolean);

/** Proje düzeyi öznitelik tanımları (Forma: Attributes settings; proje yöneticisi) */
export function FileAttributeSettings({ projectId }: { projectId: string }) {
  const list = useFileAttributes(projectId);
  const m = useFileAttributeMutations(projectId);
  const [editing, setEditing] = useState<FileAttribute | 'new' | null>(null);
  return (
    <Stack aria-label="Dosya öznitelikleri">
      <ErrorAlert error={list.error ?? m.remove.error} />
      {list.isPending && <Skeleton h={60} />}
      {(list.data ?? []).length > 0 && (
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Ad</Table.Th>
              <Table.Th>Tür</Table.Th>
              <Table.Th>Değerler</Table.Th>
              <Table.Th>Açıklama</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {list.data?.map((a) => (
              <Table.Tr key={a.id} data-testid={`file-attribute-${a.name}`}>
                <Table.Td>{a.name}</Table.Td>
                <Table.Td>{FILE_ATTRIBUTE_KIND_LABELS[a.kind]}</Table.Td>
                <Table.Td>{a.options.join(', ') || '—'}</Table.Td>
                <Table.Td>{a.description ?? '—'}</Table.Td>
                <Table.Td>
                  <Group gap={4} wrap="nowrap">
                    <Button size="compact-xs" variant="subtle" onClick={() => setEditing(a)}>
                      Düzenle
                    </Button>
                    <ActionIcon
                      size="xs"
                      variant="subtle"
                      color="red"
                      aria-label={`${a.name} özniteliğini sil`}
                      onClick={() => m.remove.mutate(a.id)}
                    >
                      ×
                    </ActionIcon>
                  </Group>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      <Group>
        <Button variant="default" onClick={() => setEditing('new')}>
          Öznitelik oluştur
        </Button>
      </Group>
      <Modal
        opened={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Yeni öznitelik' : `Öznitelik: ${editing?.name ?? ''}`}
      >
        {editing && (
          <AttributeForm
            key={editing === 'new' ? 'new' : editing.id}
            projectId={projectId}
            attribute={editing === 'new' ? null : editing}
            onDone={() => setEditing(null)}
          />
        )}
      </Modal>
    </Stack>
  );
}

function AttributeForm({
  projectId,
  attribute,
  onDone,
}: {
  projectId: string;
  attribute: FileAttribute | null;
  onDone: () => void;
}) {
  const m = useFileAttributeMutations(projectId);
  const [name, setName] = useState(attribute?.name ?? '');
  const [kind, setKind] = useState<FileAttributeKind>(attribute?.kind ?? 'text');
  const [options, setOptions] = useState(attribute?.options.join('\n') ?? '');
  const [description, setDescription] = useState(attribute?.description ?? '');
  const save = attribute ? m.update : m.create;
  return (
    <Stack>
      <TextInput
        label="Ad"
        data-autofocus
        value={name}
        onChange={(e) => {
          const v = e.currentTarget.value;
          setName(v);
        }}
      />
      <Select
        label="Tür"
        aria-label="Öznitelik türü"
        data={KIND_OPTIONS}
        value={kind}
        allowDeselect={false}
        disabled={!!attribute}
        description={attribute ? 'Tür oluşturulduktan sonra değiştirilemez' : undefined}
        onChange={(k) => k && setKind(k as FileAttributeKind)}
      />
      {kind === 'list' && (
        <Textarea
          label="Değerler"
          description="Her satıra bir değer"
          autosize
          minRows={3}
          value={options}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setOptions(v);
          }}
        />
      )}
      <TextInput
        label="Açıklama"
        value={description}
        onChange={(e) => {
          const v = e.currentTarget.value;
          setDescription(v);
        }}
      />
      <ErrorAlert error={save.error} />
      <Group justify="flex-end">
        <Button variant="default" onClick={onDone}>
          Vazgeç
        </Button>
        <Button
          loading={save.isPending}
          disabled={!name.trim() || (kind === 'list' && parseOptions(options).length === 0)}
          onClick={() => {
            const body = {
              name: name.trim(),
              ...(kind === 'list' && { options: parseOptions(options) }),
              description: description.trim() || null,
            };
            if (attribute) m.update.mutate({ id: attribute.id, ...body }, { onSuccess: onDone });
            else m.create.mutate({ ...body, kind }, { onSuccess: onDone });
          }}
        >
          Kaydet
        </Button>
      </Group>
    </Stack>
  );
}

// --- Klasör ayarı ---

/**
 * Klasörün öznitelikleri (Forma: Attributes settings): proje özniteliklerinden seçilir, zorunlu
 * yapılır; kendi ayarı yoksa üst klasörden devralınır.
 */
export function FolderAttributesModal({
  projectId,
  folderId,
  folderName,
  opened,
  onClose,
}: {
  projectId: string;
  folderId: string;
  folderName: string;
  opened: boolean;
  onClose: () => void;
}) {
  const all = useFileAttributes(projectId);
  const f = useFolderAttributes(opened ? folderId : null);
  return (
    <Modal opened={opened} onClose={onClose} title={`Öznitelikler: ${folderName}`} size="lg">
      {(f.query.isPending || all.isPending) && <Skeleton h={120} />}
      <ErrorAlert error={f.query.error ?? all.error} />
      {f.query.data && all.data && (
        <FolderAttributesForm
          key={JSON.stringify(f.query.data)}
          attributes={all.data}
          settings={f.query.data}
          saving={f.save.isPending}
          error={f.save.error}
          onSave={(input) => f.save.mutate(input, { onSuccess: onClose })}
          onCancel={onClose}
        />
      )}
    </Modal>
  );
}

function FolderAttributesForm({
  attributes,
  settings,
  saving,
  error,
  onSave,
  onCancel,
}: {
  attributes: FileAttribute[];
  settings: NonNullable<ReturnType<typeof useFolderAttributes>['query']['data']>;
  saving: boolean;
  error: unknown;
  onSave: (input: Parameters<ReturnType<typeof useFolderAttributes>['save']['mutate']>[0]) => void;
  onCancel: () => void;
}) {
  const [inherit, setInherit] = useState(!settings.own);
  const [items, setItems] = useState(settings.items);
  const has = (id: string) => items.some((i) => i.attributeId === id);
  const was = (id: string) => settings.items.some((i) => i.attributeId === id);
  return (
    <Stack>
      <Switch
        label={
          settings.inheritedFrom
            ? `Üst klasörden devral (${settings.inheritedFrom.name})`
            : 'Üst klasörden devral'
        }
        checked={inherit}
        disabled={!settings.canManage && settings.own}
        onChange={(e) => {
          const on = e.currentTarget.checked;
          setInherit(on);
        }}
      />
      {attributes.length === 0 && (
        <Text size="sm" c="dimmed">
          Projede öznitelik yok; proje yöneticisi Ayarlar'dan oluşturur.
        </Text>
      )}
      {!inherit && (
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Öznitelik</Table.Th>
              <Table.Th>Klasörde</Table.Th>
              <Table.Th>Zorunlu</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {attributes.map((a) => (
              <Table.Tr key={a.id}>
                <Table.Td>
                  {a.name}{' '}
                  <Text span size="xs" c="dimmed">
                    ({FILE_ATTRIBUTE_KIND_LABELS[a.kind]})
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Checkbox
                    aria-label={`${a.name} klasörde`}
                    checked={has(a.id)}
                    // Var olanı çıkarmak Yönet ister (Forma)
                    disabled={has(a.id) && was(a.id) && !settings.canManage}
                    onChange={(e) => {
                      const on = e.currentTarget.checked;
                      setItems((old) =>
                        on
                          ? [...old, { attributeId: a.id, required: false }]
                          : old.filter((i) => i.attributeId !== a.id),
                      );
                    }}
                  />
                </Table.Td>
                <Table.Td>
                  <Checkbox
                    aria-label={`${a.name} zorunlu`}
                    checked={items.find((i) => i.attributeId === a.id)?.required ?? false}
                    disabled={!has(a.id) || !settings.canManage}
                    onChange={(e) => {
                      const on = e.currentTarget.checked;
                      setItems((old) =>
                        old.map((i) => (i.attributeId === a.id ? { ...i, required: on } : i)),
                      );
                    }}
                  />
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      <Text size="xs" c="dimmed">
        Kendi ayarı olmayan alt klasörler bu ayarı devralır. Zorunluluğu değiştirmek ve klasörden
        öznitelik çıkarmak Yönet yetkisi ister.
      </Text>
      <ErrorAlert error={error} />
      <Group justify="flex-end">
        <Button variant="default" onClick={onCancel}>
          Vazgeç
        </Button>
        <Button
          loading={saving}
          onClick={() => onSave(inherit ? { inherit: true } : { inherit: false, items })}
        >
          Kaydet
        </Button>
      </Group>
    </Stack>
  );
}

// --- Toplu düzenleme (Forma: Edit attribute values) ---

export function BulkAttributesModal({
  folderId,
  attributes,
  documents,
  opened,
  onClose,
}: {
  folderId: string;
  attributes: EffectiveAttribute[];
  documents: DocumentItem[];
  opened: boolean;
  onClose: () => void;
}) {
  const m = useAttributeValueMutations();
  const [values, setValues] = useState<Record<string, Record<string, string | null>>>(() =>
    Object.fromEntries(documents.map((d) => [d.id, { ...d.attributes }])),
  );
  const changed = documents
    .map((d) => {
      const v = values[d.id] ?? {};
      const diff = Object.fromEntries(
        attributes
          .filter((a) => (v[a.id] ?? null) !== (d.attributes[a.id] ?? null))
          .map((a) => [a.id, v[a.id] ?? null]),
      );
      return { documentId: d.id, values: diff };
    })
    .filter((r) => Object.keys(r.values).length > 0);
  return (
    <Modal opened={opened} onClose={onClose} title="Öznitelikleri düzenle" size="xl">
      <Stack>
        <Table data-testid="bulk-attributes">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Dosya</Table.Th>
              {attributes.map((a) => (
                <Table.Th key={a.id}>
                  {a.name}
                  {a.required && (
                    <Text span c="red">
                      {' '}
                      *
                    </Text>
                  )}
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {documents.map((d) => (
              <Table.Tr key={d.id}>
                <Table.Td>{d.name}</Table.Td>
                {attributes.map((a) => (
                  <Table.Td key={a.id} miw={140}>
                    <AttributeInput
                      attribute={{ ...a, name: `${d.name} ${a.name}` }}
                      label={false}
                      value={values[d.id]?.[a.id] ?? null}
                      onChange={(v) =>
                        setValues((old) => ({ ...old, [d.id]: { ...old[d.id], [a.id]: v } }))
                      }
                    />
                  </Table.Td>
                ))}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
        <ErrorAlert error={m.setMany.error} />
        <Group justify="space-between">
          <Text size="sm" c="dimmed">
            {changed.length} dosyada değişiklik
          </Text>
          <Group>
            <Button variant="default" onClick={onClose}>
              Vazgeç
            </Button>
            <Button
              disabled={changed.length === 0}
              loading={m.setMany.isPending}
              onClick={() => m.setMany.mutate({ folderId, rows: changed }, { onSuccess: onClose })}
            >
              Kaydet
            </Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

// --- Ayrıntılar paneli (Forma: View File Details) ---

export function DocumentDetailsDrawer({
  documentId,
  onClose,
}: {
  documentId: string | null;
  onClose: () => void;
}) {
  const details = useDocumentDetails(documentId);
  const d = details.data;
  return (
    <Drawer
      opened={documentId !== null}
      onClose={onClose}
      position="right"
      size="md"
      title={d ? d.document.name : 'Ayrıntılar'}
    >
      <ErrorAlert error={details.error} />
      {details.isPending && <Skeleton h={200} />}
      {d && <DetailsBody key={JSON.stringify(d.attributes)} details={d} />}
    </Drawer>
  );
}

function DetailsBody({
  details: d,
}: {
  details: NonNullable<ReturnType<typeof useDocumentDetails>['data']>;
}) {
  const m = useAttributeValueMutations();
  const v = d.document.latestVersion;
  const [values, setValues] = useState<Record<string, string | null>>(() =>
    Object.fromEntries(d.attributes.map((a) => [a.id, a.value])),
  );
  const dirty = d.attributes.filter((a) => (values[a.id] ?? null) !== a.value);
  const issues = Object.entries(d.issues);
  return (
    <Stack data-testid="document-details">
      <Title order={6}>Genel bilgiler</Title>
      <SimpleGrid cols={2} spacing="xs">
        <Field label="Sürüm">v{v.number}</Field>
        <Field label="Boyut">{formatBytes(v.sizeBytes)}</Field>
        <Field label="Sürümü ekleyen">{v.uploadedBy.name}</Field>
        <Field label="Son değişiklik">{formatDateTime(v.createdAt)}</Field>
        <Field label="Konum">{d.path.map((p) => p.name).join(' / ')}</Field>
        {d.document.lock && (
          <Field label="Kilit">
            {d.document.lock.by.name} · {formatDateTime(d.document.lock.at)}
          </Field>
        )}
      </SimpleGrid>
      <Title order={6}>İşaretlemeler</Title>
      <Text size="sm" data-testid="details-markups">
        Yayımlanmış: {d.markups.published} · Taslaklarım: {d.markups.unpublished}
      </Text>
      <Title order={6}>Issues</Title>
      {issues.length === 0 ? (
        <Text size="sm" c="dimmed">
          Bu dosyaya yerleştirilmiş Issue yok.
        </Text>
      ) : (
        <Group gap={6} data-testid="details-issues">
          {issues.map(([status, n]) => (
            <Badge key={status} variant="light" tt="none">
              {ISSUE_STATUS_LABELS[status as IssueStatus] ?? status}: {n}
            </Badge>
          ))}
        </Group>
      )}
      <Title order={6}>Öznitelikler</Title>
      {d.attributes.length === 0 ? (
        <Text size="sm" c="dimmed">
          Bu klasörde öznitelik yok.
        </Text>
      ) : (
        <Stack gap="xs">
          {d.attributes.map((a) => (
            <AttributeInput
              key={a.id}
              attribute={a}
              value={values[a.id] ?? null}
              disabled={!d.canEditAttributes}
              onChange={(value) => setValues((old) => ({ ...old, [a.id]: value }))}
            />
          ))}
          <ErrorAlert error={m.setOne.error} />
          {d.canEditAttributes && (
            <Group justify="flex-end">
              <Button
                size="xs"
                disabled={dirty.length === 0}
                loading={m.setOne.isPending}
                onClick={() =>
                  m.setOne.mutate({
                    documentId: d.document.id,
                    values: Object.fromEntries(dirty.map((a) => [a.id, values[a.id] ?? null])),
                  })
                }
              >
                Öznitelikleri kaydet
              </Button>
            </Group>
          )}
        </Stack>
      )}
    </Stack>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text size="sm" component="div">
        {children}
      </Text>
    </div>
  );
}
