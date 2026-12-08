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
import { Icon } from '../../components/Icon.js';
import { formatDateTime } from '../../labels.js';

export type DocumentMenuAction =
  'details' | 'activities' | 'rename' | 'move' | 'copy' | 'lock' | 'unlock' | 'delete';

/** Dosya satırının işlem menüsü; yalnızca izin verilen işlemler görünür */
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
    ['details', 'Details', true],
    // Forma: dosya etkinliklerini Düzenle seviyesi görür
    ['activities', 'Activity', canFolder(level, 'document.edit')],
    ['rename', 'Rename', can('rename')],
    ['move', 'Move', can('move')],
    ['copy', 'Copy', canFolder(level, 'document.download')],
    ['lock', 'Lock', !doc.lock && can('lock')],
    ['unlock', 'Unlock', !!doc.lock && can('unlock')],
    ['delete', 'Delete', can('delete')],
  ];
  return <ActionsMenu label={`Actions for ${doc.name}`} items={items} onAction={onAction} />;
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
    ['rename', 'Rename', manage],
    ['move', 'Move', manage],
    ['delete', 'Delete', manage],
  ];
  return <ActionsMenu label={`Actions for ${folder.name}`} items={items} onAction={onAction} />;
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
          <Icon name="more" size={18} />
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
            label="New name"
            data-autofocus
            value={name}
            error={invalid}
            onChange={(e) => setName(e.currentTarget.value)}
          />
          <ErrorAlert error={error} />
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              Save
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
          <Stack gap={4} mih={80} aria-label="Folders">
            {data.folders.length === 0 && (
              <Text c="dimmed" size="sm">
                No subfolders.
              </Text>
            )}
            {data.folders.map((f) => (
              // Taşınan klasörün içine girilemez (kendi altına taşınamaz)
              <UnstyledButton
                key={f.id}
                onClick={() => setCurrent(f.id)}
                disabled={blocked(f.id) && required === 'folder.create'}
                aria-label={`Open ${f.name}`}
              >
                <Group gap={8} c={blocked(f.id) ? 'dimmed' : 'var(--link)'}>
                  <Icon name="folder" size={16} />
                  <Text inherit>{f.name}</Text>
                </Group>
              </UnstyledButton>
            ))}
          </Stack>
        )}
        <ErrorAlert error={error} />
        <Group justify="space-between">
          <Text size="sm" c="dimmed">
            Destination: {data?.folder.name ?? '…'}
          </Text>
          <Group>
            <Button variant="default" onClick={onClose}>
              Cancel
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
      title="Deleted items"
    >
      <Stack>
        <ErrorAlert error={trash.error ?? error} />
        {trash.isPending && <Skeleton h={80} />}
        {empty && <Text c="dimmed">Nothing has been deleted from this folder.</Text>}
        {trash.data && !empty && (
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Name</Table.Th>
                <Table.Th>Deleted by</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {trash.data.folders.map((f) => (
                <Table.Tr key={f.id} data-testid={`trash-${f.name}`}>
                  <Table.Td>{f.name}</Table.Td>
                  <Table.Td>
                    <Text size="sm">{by(f)}</Text>
                  </Table.Td>
                  <Table.Td>
                    {canFolder(level, 'folder.manage') && (
                      <Button
                        size="compact-xs"
                        variant="light"
                        loading={pending}
                        aria-label={`Restore ${f.name}`}
                        onClick={() => onRestoreFolder(f.id)}
                      >
                        Restore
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
                    <Table.Td>{d.name}</Table.Td>
                    <Table.Td>
                      <Text size="sm">{by(d)}</Text>
                    </Table.Td>
                    <Table.Td>
                      {canRestore && (
                        <Button
                          size="compact-xs"
                          variant="light"
                          loading={pending}
                          aria-label={`Restore ${d.name}`}
                          onClick={() => onRestoreDocument(d.id)}
                        >
                          Restore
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
