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
  Checkbox,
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
import {
  AttributeValue,
  BulkAttributesModal,
  DocumentDetailsDrawer,
  FolderAttributesModal,
} from './FileAttributes.js';
import { FileActivityDrawer, SubscriptionButton } from './FileActivity.js';
import { ZipDownloadModal } from './ZipDownload.js';
import { PdfExportModal } from './PdfExport.js';

export function FolderBrowser() {
  const project = useOutletContext<Project>();
  const { folderId = project.rootFolderId } = useParams();
  const folder = useFolder(folderId);
  const uploads = useUploads(folderId);
  const [creating, setCreating] = useState(false);
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const [permissionsOf, setPermissionsOf] = useState<string | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  // Öznitelikler (2.10a): ayrıntılar paneli, klasör ayarı, seçim + toplu düzenleme
  const [detailsOf, setDetailsOf] = useState<string | null>(null);
  const [activitiesOf, setActivitiesOf] = useState<{ id: string; name: string } | null>(null);
  const [attributesOpen, setAttributesOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [selectedFolderIds, setSelectedFolderIds] = useState<string[]>([]);
  const [zipOpen, setZipOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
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
  const attributes = folder.data?.attributes ?? [];
  const docs = folder.data?.documents ?? [];
  const selectedDocs = docs.filter((d) => selected.includes(d.id));
  const allSelected = docs.length > 0 && selectedDocs.length === docs.length;
  // İndirme: dosyalar bu klasörün seviyesiyle, alt klasörler kendi seviyesiyle (ADR 0022)
  const downloadDocs = canFolder(level, 'document.download') ? selectedDocs : [];
  const downloadFolders = (folder.data?.folders ?? []).filter(
    (f) => selectedFolderIds.includes(f.id) && canFolder(f.myLevel, 'document.download'),
  );
  const downloadCount = downloadDocs.length + downloadFolders.length;
  // PDF dışa aktarma (2.10d): yalnızca seçili PDF'ler (klasörler değil)
  const exportDocs = downloadDocs.filter((d) => isBrowserViewable(d.name));
  // Toplu öznitelik düzenleme yalnızca kullanıcının düzenleyebildiği dosyaları alır (ADR 0011)
  const editableSelected = selectedDocs.filter(
    (d) =>
      !!userId &&
      decideDocumentAction(
        level,
        { createdById: d.createdById, lockedById: d.lock?.by.id ?? null },
        userId,
        'editAttributes',
      ) === 'ok',
  );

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
          {folder.data && canFolder(level, 'document.read') && (
            <SubscriptionButton folderId={folderId} folderName={folder.data.folder.name} />
          )}
          {level && level !== 'none' && (
            <Button size="xs" variant="subtle" onClick={() => setTrashOpen(true)}>
              Silinenler
            </Button>
          )}
          {downloadCount > 0 && (
            <Button size="xs" variant="light" onClick={() => setZipOpen(true)}>
              İndir ({downloadCount})
            </Button>
          )}
          {exportDocs.length > 0 && (
            <Button size="xs" variant="light" onClick={() => setExportOpen(true)}>
              Dışa aktar ({exportDocs.length})
            </Button>
          )}
          {editableSelected.length > 0 && attributes.length > 0 && (
            <Button size="xs" variant="light" onClick={() => setBulkOpen(true)}>
              Öznitelikleri düzenle ({editableSelected.length})
            </Button>
          )}
          {canFolder(level, 'document.edit') && (
            <Button size="xs" variant="default" onClick={() => setAttributesOpen(true)}>
              Öznitelikler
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
                <Table.Th w={32}>
                  {docs.length > 0 && (
                    <Checkbox
                      aria-label="Tüm dosyaları seç"
                      checked={allSelected}
                      indeterminate={selectedDocs.length > 0 && !allSelected}
                      onChange={(e) =>
                        setSelected(e.currentTarget.checked ? docs.map((d) => d.id) : [])
                      }
                    />
                  )}
                </Table.Th>
                <Table.Th>Ad</Table.Th>
                <Table.Th>Sürüm</Table.Th>
                {attributes.map((a) => (
                  <Table.Th key={a.id}>{a.name}</Table.Th>
                ))}
                <Table.Th>Boyut</Table.Th>
                <Table.Th>Son değişiklik</Table.Th>
                <Table.Th>Durum</Table.Th>
                <Table.Th w={40} />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {folder.data.folders.map((f) => (
                <Table.Tr key={f.id} data-testid={`folder-${f.name}`}>
                  <Table.Td>
                    <Checkbox
                      aria-label={`${f.name} klasörünü seç`}
                      checked={selectedFolderIds.includes(f.id)}
                      onChange={(e) => {
                        const on = e.currentTarget.checked;
                        setSelectedFolderIds((s) =>
                          on ? [...s, f.id] : s.filter((x) => x !== f.id),
                        );
                      }}
                    />
                  </Table.Td>
                  <Table.Td>
                    <Anchor component={Link} to={link(f.id)}>
                      📁 {f.name}
                    </Anchor>
                  </Table.Td>
                  <Table.Td />
                  {attributes.map((a) => (
                    <Table.Td key={a.id} />
                  ))}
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
                      <Checkbox
                        aria-label={`${d.name} seç`}
                        checked={selected.includes(d.id)}
                        onChange={(e) => {
                          const on = e.currentTarget.checked;
                          setSelected((s) => (on ? [...s, d.id] : s.filter((x) => x !== d.id)));
                        }}
                      />
                    </Table.Td>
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
                    {attributes.map((a) => (
                      <Table.Td key={a.id} data-testid={`attr-${d.name}-${a.name}`}>
                        <AttributeValue attribute={a} value={d.attributes[a.id]} />
                      </Table.Td>
                    ))}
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
                          if (a === 'details') setDetailsOf(d.id);
                          else if (a === 'activities') setActivitiesOf({ id: d.id, name: d.name });
                          else if (a === 'lock' || a === 'unlock')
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
      <DocumentDetailsDrawer documentId={detailsOf} onClose={() => setDetailsOf(null)} />
      <PdfExportModal
        projectId={project.id}
        documents={exportDocs}
        opened={exportOpen}
        onClose={() => setExportOpen(false)}
        onExported={() => {
          setSelected([]);
          setSelectedFolderIds([]);
        }}
      />
      <ZipDownloadModal
        projectId={project.id}
        documents={downloadDocs}
        folders={downloadFolders}
        opened={zipOpen}
        onClose={() => setZipOpen(false)}
        onDownloaded={() => {
          setSelected([]);
          setSelectedFolderIds([]);
        }}
      />
      <FileActivityDrawer
        document={activitiesOf}
        projectName={project.name}
        onClose={() => setActivitiesOf(null)}
      />
      {folder.data && (
        <FolderAttributesModal
          projectId={project.id}
          folderId={folderId}
          folderName={folder.data.folder.name}
          opened={attributesOpen}
          onClose={() => setAttributesOpen(false)}
        />
      )}
      {bulkOpen && (
        <BulkAttributesModal
          folderId={folderId}
          attributes={attributes}
          documents={editableSelected}
          opened={bulkOpen}
          onClose={() => {
            setBulkOpen(false);
            setSelected([]);
          }}
        />
      )}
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
