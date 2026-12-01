import {
  canFolder,
  decideDocumentAction,
  fileNameSchema,
  folderNameSchema,
  isBrowserViewable,
  type DocumentItem,
  type Folder,
  type Project,
} from '@cde/shared';
import {
  Anchor,
  Badge,
  Box,
  Breadcrumbs,
  Button,
  Group,
  Modal,
  Overlay,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
  UnstyledButton,
} from '@mantine/core';
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Link, useOutletContext, useParams } from 'react-router';
import { ApiError } from '../../api/client.js';
import { useCreateFolder, useFileOperations, useFolder, useMe } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { DERIVATIVE_STATUS, formatBytes, formatDate, formatDateTime } from '../../labels.js';
import { droppedEntries, fromEntries, fromInputFiles } from '../../upload/folder-files.js';
import { useUploads } from '../../upload/useUploads.js';
import {
  DocumentMenu,
  FolderMenu,
  FolderPickerModal,
  NameModal,
  TrashDrawer,
} from './FileActions.js';
import { UploadPanel } from './UploadPanel.js';
import { FolderPermissionsDrawer } from './FolderPermissionsDrawer.js';
import { VersionsDrawer } from './VersionsDrawer.js';

export function FolderBrowser() {
  const project = useOutletContext<Project>();
  const { folderId = project.rootFolderId } = useParams();
  const folder = useFolder(folderId);
  const uploads = useUploads(folderId);
  const [creating, setCreating] = useState(false);
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const [permissionsOf, setPermissionsOf] = useState<string | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const ops = useFileOperations();
  const me = useMe();
  const userId = me.data?.id;
  // Menüden doğrudan yapılan işlemlerin (kilit, sil) son hatası
  const [opError, setOpError] = useState<unknown>();
  const run = (p: Promise<unknown>) => {
    setOpError(undefined);
    p.catch((e: unknown) => setOpError(e));
  };
  const closeDialog = () => setDialog(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  // React `webkitdirectory` özniteliğini tanımaz; DOM'a elle yazılır
  useEffect(() => {
    folderInput.current?.setAttribute('webkitdirectory', '');
  });
  const link = (id: string) => `/projects/${project.id}/folders/${id}`;
  const level = folder.data?.folder.myLevel;
  const canUpload = canFolder(level, 'document.upload');
  // Yetkisiz klasör 404'tür (ADR 0010); kökte bu, kişiye henüz yetki verilmediği anlamına gelir
  const noAccess =
    folderId === project.rootFolderId &&
    folder.error instanceof ApiError &&
    folder.error.status === 404;

  const dropHandlers = canUpload
    ? {
        onDragOver: (e: DragEvent) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setDragging(true);
        },
        onDragLeave: (e: DragEvent) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        },
        onDrop: (e: DragEvent) => {
          e.preventDefault();
          setDragging(false);
          // Klasör bırakıldıysa ağaç gezilir (girdiler olay bitmeden alınmalı)
          const entries = droppedEntries(e.dataTransfer.items);
          if (entries) void fromEntries(entries).then(uploads.addFolder);
          else uploads.add([...e.dataTransfer.files]);
        },
      }
    : {};

  const empty =
    folder.data && folder.data.folders.length === 0 && folder.data.documents.length === 0;

  return (
    <Stack>
      <Group justify="space-between">
        <Breadcrumbs>
          {folder.data?.path.map((p, i, all) =>
            i === all.length - 1 ? (
              <Text key={p.id} fw={600}>
                {p.name}
              </Text>
            ) : (
              <Anchor key={p.id} component={Link} to={link(p.id)}>
                {p.name}
              </Anchor>
            ),
          )}
        </Breadcrumbs>
        <Group gap="xs">
          {level && level !== 'none' && (
            <Button size="xs" variant="subtle" onClick={() => setTrashOpen(true)}>
              Silinenler
            </Button>
          )}
          {canFolder(level, 'folder.manage') && (
            <Button size="xs" variant="default" onClick={() => setPermissionsOf(folderId)}>
              Yetkiler
            </Button>
          )}
          {canFolder(level, 'folder.create') && (
            <Button size="xs" variant="default" onClick={() => setCreating(true)}>
              Yeni klasör
            </Button>
          )}
          {canUpload && (
            <>
              <Button size="xs" onClick={() => fileInput.current?.click()}>
                Dosya yükle
              </Button>
              <input
                ref={fileInput}
                type="file"
                multiple
                hidden
                data-testid="file-input"
                onChange={(e) => {
                  const files = [...(e.currentTarget.files ?? [])];
                  e.currentTarget.value = ''; // aynı dosya tekrar seçilebilsin
                  uploads.add(files);
                }}
              />
              <Button size="xs" variant="default" onClick={() => folderInput.current?.click()}>
                Klasör yükle
              </Button>
              <input
                ref={folderInput}
                type="file"
                multiple
                hidden
                data-testid="folder-input"
                onChange={(e) => {
                  const files = [...(e.currentTarget.files ?? [])];
                  e.currentTarget.value = '';
                  void uploads.addFolder(fromInputFiles(files));
                }}
              />
            </>
          )}
        </Group>
      </Group>

      <UploadPanel
        items={uploads.items}
        onCancel={uploads.cancel}
        onClear={uploads.clearFinished}
      />
      {noAccess ? (
        <Text c="dimmed">
          Bu projede size henüz klasör yetkisi verilmedi. Proje yöneticinize başvurun.
        </Text>
      ) : (
        <ErrorAlert error={folder.error} />
      )}
      <ErrorAlert error={opError} />
      {uploads.folderError && <ErrorAlert error={new Error(uploads.folderError)} />}
      {level === 'none' && (
        <Text c="dimmed" size="sm">
          Bu klasörün içeriğini görme yetkiniz yok; yalnızca erişebildiğiniz alt klasörler
          listelenir.
        </Text>
      )}
      {folder.isPending && <Skeleton h={120} />}

      <Box pos="relative" mih={120} {...dropHandlers}>
        {dragging && (
          <Overlay
            color="var(--mantine-color-blue-1)"
            backgroundOpacity={0.85}
            blur={1}
            radius="md"
            center
          >
            <Text fw={600} c="blue">
              Yüklemek için dosyaları bırakın
            </Text>
          </Overlay>
        )}
        {empty && level !== 'none' && (
          <Text c="dimmed">
            Bu klasör boş.{canUpload && ' Dosyaları buraya sürükleyip bırakabilirsiniz.'}
          </Text>
        )}
        {folder.data && !empty && (
          <Table highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Ad</Table.Th>
                <Table.Th>Sürüm</Table.Th>
                <Table.Th>Boyut</Table.Th>
                <Table.Th>Son değişiklik</Table.Th>
                <Table.Th>Durum</Table.Th>
                <Table.Th w={40} />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {folder.data.folders.map((f) => (
                <Table.Tr key={f.id}>
                  <Table.Td>
                    <Anchor component={Link} to={link(f.id)}>
                      📁 {f.name}
                    </Anchor>
                  </Table.Td>
                  <Table.Td />
                  <Table.Td />
                  <Table.Td>{formatDate(f.createdAt)}</Table.Td>
                  <Table.Td />
                  <Table.Td>
                    <FolderMenu
                      folder={f}
                      onAction={(a) => {
                        if (a === 'delete') {
                          if (window.confirm(`"${f.name}" klasörü ve içindekiler silinsin mi?`))
                            run(ops.deleteFolder.mutateAsync(f.id));
                        } else
                          setDialog({
                            kind: a === 'rename' ? 'renameFolder' : 'moveFolder',
                            folder: f,
                          });
                      }}
                    />
                  </Table.Td>
                </Table.Tr>
              ))}
              {folder.data.documents.map((d) => {
                const v = d.latestVersion;
                return (
                  <Table.Tr key={d.id} data-testid={`doc-${d.name}`}>
                    <Table.Td>
                      <UnstyledButton
                        onClick={() => setHistoryOf(d.id)}
                        aria-label={`${d.name} sürüm geçmişi`}
                      >
                        <Text c="blue">📄 {d.name}</Text>
                      </UnstyledButton>
                      {d.lock && (
                        <Text
                          span
                          ml={6}
                          size="sm"
                          title={`Kilitleyen: ${d.lock.by.name}`}
                          aria-label={`Kilitli: ${d.lock.by.name}`}
                        >
                          🔒
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td>
                      <Badge variant="light" size="sm" tt="none">
                        v{v.number}
                      </Badge>
                    </Table.Td>
                    <Table.Td>{formatBytes(v.sizeBytes)}</Table.Td>
                    <Table.Td>
                      <Text size="sm">{formatDateTime(v.createdAt)}</Text>
                      <Text size="xs" c="dimmed">
                        {v.uploadedBy.name}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      {/* PDF'ler dönüştürülmeden doğrudan pdf.js ile açılır (view-url yalnızca PDF) */}
                      {isBrowserViewable(d.name) && (
                        <Button
                          size="compact-xs"
                          variant="light"
                          component={Link}
                          to={`/projects/${project.id}/pdf/${v.id}`}
                          aria-label={`${d.name} görüntüle`}
                        >
                          Görüntüle
                        </Button>
                      )}
                      {v.derivatives.map((x) =>
                        x.kind === 'fragments' && x.status === 'ready' ? (
                          <Button
                            key={x.kind}
                            size="compact-xs"
                            variant="light"
                            component={Link}
                            to={`/projects/${project.id}/view/${v.id}`}
                            aria-label={`${d.name} görüntüle`}
                          >
                            Görüntüle
                          </Button>
                        ) : (
                          <Badge
                            key={x.kind}
                            size="sm"
                            variant="dot"
                            color={DERIVATIVE_STATUS[x.status].color}
                          >
                            {DERIVATIVE_STATUS[x.status].label}
                          </Badge>
                        ),
                      )}
                    </Table.Td>
                    <Table.Td>
                      <DocumentMenu
                        doc={d}
                        level={level}
                        userId={userId}
                        onAction={(a) => {
                          if (a === 'lock' || a === 'unlock')
                            run(ops.lockDocument.mutateAsync({ id: d.id, locked: a === 'lock' }));
                          else if (a === 'delete') {
                            if (
                              window.confirm(
                                `"${d.name}" silinsin mi? Silinenlerden geri yüklenebilir.`,
                              )
                            )
                              run(ops.deleteDocument.mutateAsync(d.id));
                          } else
                            setDialog({
                              kind:
                                a === 'rename' ? 'renameDoc' : a === 'move' ? 'moveDoc' : 'copyDoc',
                              doc: d,
                            });
                        }}
                      />
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        )}
      </Box>

      <CreateFolderModal parentId={folderId} opened={creating} onClose={() => setCreating(false)} />
      <FolderPermissionsDrawer
        projectId={project.id}
        folderId={permissionsOf}
        onClose={() => setPermissionsOf(null)}
      />
      <VersionsDrawer
        documentId={historyOf}
        canDownload={canFolder(level, 'document.download')}
        canMakeCurrent={(() => {
          const d = folder.data?.documents.find((x) => x.id === historyOf);
          return (
            !!d &&
            !!userId &&
            decideDocumentAction(
              level,
              { createdById: d.createdById, lockedById: d.lock?.by.id ?? null },
              userId,
              'makeCurrent',
            ) === 'ok'
          );
        })()}
        onClose={() => setHistoryOf(null)}
      />
      <TrashDrawer
        folderId={trashOpen ? folderId : null}
        level={level}
        userId={userId}
        pending={ops.restoreDocument.isPending || ops.restoreFolder.isPending}
        error={ops.restoreDocument.error ?? ops.restoreFolder.error}
        onRestoreDocument={(id) => ops.restoreDocument.mutate(id)}
        onRestoreFolder={(id) => ops.restoreFolder.mutate(id)}
        onClose={() => setTrashOpen(false)}
      />
      {dialog && (
        <OperationDialog
          dialog={dialog}
          folderId={folderId}
          rootFolderId={project.rootFolderId}
          ops={ops}
          onClose={closeDialog}
        />
      )}
    </Stack>
  );
}

type Dialog =
  | { kind: 'renameDoc' | 'moveDoc' | 'copyDoc'; doc: DocumentItem }
  | { kind: 'renameFolder' | 'moveFolder'; folder: Folder };

/** Ad veya hedef klasör isteyen işlemlerin penceresi; başarıda kapanır */
function OperationDialog({
  dialog,
  folderId,
  rootFolderId,
  ops,
  onClose,
}: {
  dialog: Dialog;
  folderId: string;
  rootFolderId: string;
  ops: ReturnType<typeof useFileOperations>;
  onClose: () => void;
}) {
  const done = { onSuccess: onClose };
  switch (dialog.kind) {
    case 'renameDoc':
      return (
        <NameModal
          title="Dosyayı yeniden adlandır"
          initial={dialog.doc.name}
          schema={fileNameSchema}
          pending={ops.renameDocument.isPending}
          error={ops.renameDocument.error}
          onSubmit={(name) => ops.renameDocument.mutate({ id: dialog.doc.id, name }, done)}
          onClose={onClose}
        />
      );
    case 'renameFolder':
      return (
        <NameModal
          title="Klasörü yeniden adlandır"
          initial={dialog.folder.name}
          schema={folderNameSchema}
          pending={ops.renameFolder.isPending}
          error={ops.renameFolder.error}
          onSubmit={(name) => ops.renameFolder.mutate({ id: dialog.folder.id, name }, done)}
          onClose={onClose}
        />
      );
    case 'moveDoc':
    case 'copyDoc': {
      const m = dialog.kind === 'moveDoc' ? ops.moveDocument : ops.copyDocument;
      const verb = dialog.kind === 'moveDoc' ? 'taşı' : 'kopyala';
      return (
        <FolderPickerModal
          title={`"${dialog.doc.name}" dosyasını ${verb}`}
          actionLabel={`Buraya ${verb}`}
          rootFolderId={rootFolderId}
          startFolderId={folderId}
          required="document.upload"
          forbiddenIds={[folderId]}
          pending={m.isPending}
          error={m.error}
          onPick={(targetFolderId) => m.mutate({ id: dialog.doc.id, targetFolderId }, done)}
          onClose={onClose}
        />
      );
    }
    case 'moveFolder':
      return (
        <FolderPickerModal
          title={`"${dialog.folder.name}" klasörünü taşı`}
          actionLabel="Buraya taşı"
          rootFolderId={rootFolderId}
          startFolderId={folderId}
          required="folder.create"
          forbiddenIds={[folderId, dialog.folder.id]}
          pending={ops.moveFolder.isPending}
          error={ops.moveFolder.error}
          onPick={(targetFolderId) =>
            ops.moveFolder.mutate({ id: dialog.folder.id, targetFolderId }, done)
          }
          onClose={onClose}
        />
      );
  }
}

function CreateFolderModal({
  parentId,
  opened,
  onClose,
}: {
  parentId: string;
  opened: boolean;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();
  const create = useCreateFolder(parentId);

  const close = () => {
    setName('');
    setError(undefined);
    create.reset();
    onClose();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = folderNameSchema.safeParse(name);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message);
    setError(undefined);
    create.mutate(parsed.data, { onSuccess: close });
  };

  return (
    <Modal opened={opened} onClose={close} title="Yeni klasör">
      <form onSubmit={submit} noValidate>
        <Stack>
          <TextInput
            label="Klasör adı"
            data-autofocus
            value={name}
            error={error}
            onChange={(e) => setName(e.currentTarget.value)}
          />
          <ErrorAlert error={create.error} />
          <Group justify="flex-end">
            <Button variant="default" onClick={close}>
              Vazgeç
            </Button>
            <Button type="submit" loading={create.isPending}>
              Oluştur
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
