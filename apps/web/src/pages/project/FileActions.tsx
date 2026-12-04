// Dosya ve klasör işlemleri arayüzü (ADR 0011): menüler, ad/klasör seçme pencereleri, Silinenler.
import {
  canFolder,
  decideDocumentAction,
  type DocumentAction,
  type DocumentItem,
  type Folder,
  type FolderAction,
  type FolderLevel,
} from '@cde/shared';
import {
  ActionIcon,
  Anchor,
  Breadcrumbs,
  Button,
  Drawer,
  Group,
  Menu,
  Modal,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
  UnstyledButton,
} from '@mantine/core';
import { useState, type FormEvent } from 'react';
import type { z } from 'zod';
import { useFolder, useTrash } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { formatDateTime } from '../../labels.js';

export type DocumentMenuAction =
  'details' | 'activities' | 'rename' | 'move' | 'copy' | 'lock' | 'unlock' | 'delete';

/** Dosya satırının "İşlemler" menüsü; yalnızca izin verilen işlemler görünür */
export function DocumentMenu({
  doc,
  level,
  userId,
  onAction,
}: {
  doc: DocumentItem;
  level: FolderLevel | undefined;
  userId: string | undefined;
  onAction: (action: DocumentMenuAction) => void;
}) {
  const state = { createdById: doc.createdById, lockedById: doc.lock?.by.id ?? null };
  const can = (a: DocumentAction) =>
    !!userId && decideDocumentAction(level, state, userId, a) === 'ok';
  const items: [DocumentMenuAction, string, boolean][] = [
    ['details', 'Ayrıntılar', true],
    // Forma: dosya etkinliklerini Düzenle seviyesi görür
    ['activities', 'Etkinlikler', canFolder(level, 'document.edit')],
    ['rename', 'Yeniden adlandır', can('rename')],
    ['move', 'Taşı', can('move')],
    ['copy', 'Kopyala', canFolder(level, 'document.download')],
    ['lock', 'Kilitle', !doc.lock && can('lock')],
    ['unlock', 'Kilidi aç', !!doc.lock && can('unlock')],
    ['delete', 'Sil', can('delete')],
  ];
  return <ActionsMenu label={`${doc.name} işlemleri`} items={items} onAction={onAction} />;
}

export type FolderMenuAction = 'rename' | 'move' | 'delete';

export function FolderMenu({
  folder,
  onAction,
}: {
  folder: Folder;
  onAction: (action: FolderMenuAction) => void;
}) {
  const manage = canFolder(folder.myLevel, 'folder.manage');
  const items: [FolderMenuAction, string, boolean][] = [
    ['rename', 'Yeniden adlandır', manage],
    ['move', 'Taşı', manage],
    ['delete', 'Sil', manage],
  ];
  return <ActionsMenu label={`${folder.name} işlemleri`} items={items} onAction={onAction} />;
}

function ActionsMenu<A extends string>({
  label,
  items,
  onAction,
}: {
  label: string;
  items: [A, string, boolean][];
  onAction: (action: A) => void;
}) {
  const visible = items.filter(([, , show]) => show);
  if (visible.length === 0) return null;
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon variant="subtle" color="gray" aria-label={label}>
          ⋯
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {visible.map(([action, text]) => (
          <Menu.Item
            key={action}
            {...(action === 'delete' && { color: 'red' })}
            onClick={() => onAction(action)}
          >
            {text}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}

/** Ad değiştirme penceresi (dosya veya klasör adı şeması ile doğrulanır) */
export function NameModal({
  title,
  initial,
  schema,
  pending,
  error,
  onSubmit,
  onClose,
}: {
  title: string;
  initial: string;
  schema: z.ZodType<string>;
  pending: boolean;
  error: unknown;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const [invalid, setInvalid] = useState<string>();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = schema.safeParse(name);
    if (!parsed.success) return setInvalid(parsed.error.issues[0]?.message);
    setInvalid(undefined);
    onSubmit(parsed.data);
  };
  return (
    <Modal opened onClose={onClose} title={title}>
      <form onSubmit={submit} noValidate>
        <Stack>
          <TextInput
            label="Yeni ad"
            data-autofocus
            value={name}
            error={invalid}
            onChange={(e) => setName(e.currentTarget.value)}
          />
          <ErrorAlert error={error} />
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" loading={pending}>
              Kaydet
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

/**
 * Hedef klasör seçici: kökten başlayarak gezilir; yalnızca görülebilen klasörler listelenir.
 * Seçim düğmesi hedefte `required` işlemi yapılabiliyorsa ve hedef yasaklı değilse açıktır.
 */
export function FolderPickerModal({
  title,
  actionLabel,
  rootFolderId,
  startFolderId,
  required,
  forbiddenIds,
  pending,
  error,
  onPick,
  onClose,
}: {
  title: string;
  actionLabel: string;
  rootFolderId: string;
  startFolderId: string;
  required: FolderAction;
  /** Hedef olamayacak klasörler (kaynak klasör, taşınan klasörün kendisi) */
  forbiddenIds: string[];
  pending: boolean;
  error: unknown;
  onPick: (folderId: string) => void;
  onClose: () => void;
}) {
  const [current, setCurrent] = useState(startFolderId);
  const folder = useFolder(current);
  const data = folder.data;
  const blocked = (id: string) => forbiddenIds.includes(id);
  const allowed = !!data && canFolder(data.folder.myLevel, required) && !blocked(current);
  return (
    <Modal opened onClose={onClose} title={title} size="lg">
      <Stack>
        <Breadcrumbs>
          {(data?.path ?? [{ id: rootFolderId, name: '…' }]).map((p) => (
            <Anchor key={p.id} component="button" type="button" onClick={() => setCurrent(p.id)}>
              {p.name}
            </Anchor>
          ))}
        </Breadcrumbs>
        <ErrorAlert error={folder.error} />
        {folder.isPending && <Skeleton h={80} />}
        {data && (
          <Stack gap={4} mih={80} aria-label="Klasörler">
            {data.folders.length === 0 && (
              <Text c="dimmed" size="sm">
                Alt klasör yok.
              </Text>
            )}
            {data.folders.map((f) => (
              // Taşınan klasörün içine girilemez (kendi altına taşınamaz)
              <UnstyledButton
                key={f.id}
                onClick={() => setCurrent(f.id)}
                disabled={blocked(f.id) && required === 'folder.create'}
                aria-label={`${f.name} klasörüne gir`}
              >
                <Text c={blocked(f.id) ? 'dimmed' : 'blue'}>📁 {f.name}</Text>
              </UnstyledButton>
            ))}
          </Stack>
        )}
        <ErrorAlert error={error} />
        <Group justify="space-between">
          <Text size="sm" c="dimmed">
            Hedef: {data?.folder.name ?? '…'}
          </Text>
          <Group>
            <Button variant="default" onClick={onClose}>
              Vazgeç
            </Button>
            <Button disabled={!allowed} loading={pending} onClick={() => onPick(current)}>
              {actionLabel}
            </Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

/** Klasörün "Silinenler" çekmecesi: doğrudan bu klasörden silinmiş dosya ve klasörler */
export function TrashDrawer({
  folderId,
  level,
  userId,
  pending,
  error,
  onRestoreDocument,
  onRestoreFolder,
  onClose,
}: {
  folderId: string | null;
  level: FolderLevel | undefined;
  userId: string | undefined;
  pending: boolean;
  error: unknown;
  onRestoreDocument: (id: string) => void;
  onRestoreFolder: (id: string) => void;
  onClose: () => void;
}) {
  const trash = useTrash(folderId);
  const empty = trash.data && trash.data.folders.length + trash.data.documents.length === 0;
  const by = (x: { deletedBy: { name: string } | null; deletedAt: string }) =>
    `${x.deletedBy?.name ?? '—'} · ${formatDateTime(x.deletedAt)}`;
  return (
    <Drawer
      opened={folderId !== null}
      onClose={onClose}
      position="right"
      size="lg"
      title="Silinenler"
    >
      <Stack>
        <ErrorAlert error={trash.error ?? error} />
        {trash.isPending && <Skeleton h={80} />}
        {empty && <Text c="dimmed">Bu klasörde silinmiş öğe yok.</Text>}
        {trash.data && !empty && (
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Ad</Table.Th>
                <Table.Th>Silen</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {trash.data.folders.map((f) => (
                <Table.Tr key={f.id} data-testid={`trash-${f.name}`}>
                  <Table.Td>📁 {f.name}</Table.Td>
                  <Table.Td>
                    <Text size="sm">{by(f)}</Text>
                  </Table.Td>
                  <Table.Td>
                    {canFolder(level, 'folder.manage') && (
                      <Button
                        size="compact-xs"
                        variant="light"
                        loading={pending}
                        aria-label={`${f.name} geri yükle`}
                        onClick={() => onRestoreFolder(f.id)}
                      >
                        Geri yükle
                      </Button>
                    )}
                  </Table.Td>
                </Table.Tr>
              ))}
              {trash.data.documents.map((d) => {
                const state = { createdById: d.createdById, lockedById: d.lock?.by.id ?? null };
                const canRestore =
                  !!userId && decideDocumentAction(level, state, userId, 'restore') === 'ok';
                return (
                  <Table.Tr key={d.id} data-testid={`trash-${d.name}`}>
                    <Table.Td>📄 {d.name}</Table.Td>
                    <Table.Td>
                      <Text size="sm">{by(d)}</Text>
                    </Table.Td>
                    <Table.Td>
                      {canRestore && (
                        <Button
                          size="compact-xs"
                          variant="light"
                          loading={pending}
                          aria-label={`${d.name} geri yükle`}
                          onClick={() => onRestoreDocument(d.id)}
                        >
                          Geri yükle
                        </Button>
                      )}
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        )}
      </Stack>
    </Drawer>
  );
}
