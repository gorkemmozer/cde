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
  Badge,
  Button,
  Checkbox,
  Group,
  Menu,
  Modal,
  Overlay,
  Skeleton,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Link, useOutletContext, useParams } from 'react-router';
import { ApiError } from '../../api/client.js';
import { useCreateFolder, useFileOperations, useFolder, useMe } from '../../api/hooks.js';
import { BulkBar } from '../../components/apc/BulkBar.js';
import { EmptyState } from '../../components/apc/EmptyState.js';
import { Inspector } from '../../components/apc/Inspector.js';
import { PageHeader } from '../../components/apc/PageHeader.js';
import { Segmented } from '../../components/apc/Segmented.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { Icon } from '../../components/Icon.js';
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
import { VersionsPanel } from './VersionsPanel.js';
import {
  AttributeValue,
  BulkAttributesModal,
  DocumentDetailsPanel,
  FolderAttributesModal,
} from './FileAttributes.js';
import { FileActivityPanel, SubscriptionButton } from './FileActivity.js';
import { FolderTree } from './FolderTree.js';
import { ZipDownloadModal } from './ZipDownload.js';
import { PdfExportModal } from './PdfExport.js';

type InspectorTab = 'details' | 'versions' | 'activity';

/** Dosya simgesi karosundaki uzantı (en çok 4 harf) */
const extOf = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1, dot + 5).toLocaleUpperCase('en') : 'FILE';
};

/**
 * Dosyalar (Tasarım Sistemi 2, dilim U2a): sayfa başlığı (yol, klasör adı, eylemler), klasör
 * ağacı, liste (seçim + altta toplu işlem çubuğu) ve seçili dosya için yüzen inspector (ayrıntılar,
 * sürümler, etkinlik). Dosyalar listeye sürüklenip bırakılarak da yüklenir.
 */
export function FolderBrowser() {
  const project = useOutletContext<Project>();
  const { folderId = project.rootFolderId } = useParams();
  const folder = useFolder(folderId);
  const uploads = useUploads(folderId);
  const [creating, setCreating] = useState(false);
  const [permissionsOf, setPermissionsOf] = useState<string | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const [inspected, setInspected] = useState<{ id: string; tab: InspectorTab } | null>(null);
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
  // Başka klasöre geçince seçim ve inspector kapanır (render sırasında, React önerisi)
  const [shownFolderId, setShownFolderId] = useState(folderId);
  if (shownFolderId !== folderId) {
    setShownFolderId(folderId);
    setSelected([]);
    setSelectedFolderIds([]);
    setInspected(null);
  }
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

  const data = folder.data;
  const empty = data && data.folders.length === 0 && data.documents.length === 0;
  const attributes = data?.attributes ?? [];
  const docs = data?.documents ?? [];
  const selectedDocs = docs.filter((d) => selected.includes(d.id));
  const allSelected = docs.length > 0 && selectedDocs.length === docs.length;
  // İndirme: dosyalar bu klasörün seviyesiyle, alt klasörler kendi seviyesiyle (ADR 0022)
  const downloadDocs = canFolder(level, 'document.download') ? selectedDocs : [];
  const downloadFolders = (data?.folders ?? []).filter(
    (f) => selectedFolderIds.includes(f.id) && canFolder(f.myLevel, 'document.download'),
  );
  const downloadCount = downloadDocs.length + downloadFolders.length;
  // PDF dışa aktarma (2.10d): yalnızca seçili PDF'ler (klasörler değil)
  const exportDocs = downloadDocs.filter((d) => isBrowserViewable(d.name));
  // Toplu öznitelik düzenleme yalnızca kullanıcının düzenleyebildiği dosyaları alır (ADR 0011)
  const can = (d: DocumentItem, action: Parameters<typeof decideDocumentAction>[3]) =>
    !!userId &&
    decideDocumentAction(
      level,
      { createdById: d.createdById, lockedById: d.lock?.by.id ?? null },
      userId,
      action,
    ) === 'ok';
  const editableSelected = selectedDocs.filter((d) => can(d, 'editAttributes'));
  const selectionCount = selectedDocs.length + selectedFolderIds.length;
  const clearSelection = () => {
    setSelected([]);
    setSelectedFolderIds([]);
  };
  const inspectedDoc = docs.find((d) => d.id === inspected?.id) ?? null;
  const canSeeActivity = canFolder(level, 'document.edit');
  const path = data?.path ?? [];
  const moreActions: { label: string; onClick: () => void; show: boolean }[] = [
    {
      label: 'Deleted items',
      onClick: () => setTrashOpen(true),
      show: !!level && level !== 'none',
    },
    {
      label: 'Attributes',
      onClick: () => setAttributesOpen(true),
      show: canFolder(level, 'document.edit'),
    },
    {
      label: 'Permissions',
      onClick: () => setPermissionsOf(folderId),
      show: canFolder(level, 'folder.manage'),
    },
  ].filter((a) => a.show);

  return (
    <div className="apc-page">
      <PageHeader
        breadcrumb={path.slice(0, -1).map((p) => ({ label: p.name, to: link(p.id) }))}
        title={data?.folder.name ?? (folder.isPending ? '…' : 'Files')}
        meta={
          data &&
          `${data.folders.length} ${data.folders.length === 1 ? 'folder' : 'folders'} · ${
            data.documents.length
          } ${data.documents.length === 1 ? 'file' : 'files'}`
        }
        actions={
          data && (
            <>
              {canFolder(level, 'document.read') && (
                <SubscriptionButton folderId={folderId} folderName={data.folder.name} />
              )}
              {moreActions.length > 0 && (
                <Menu position="bottom-end" withinPortal>
                  <Menu.Target>
                    <Button variant="default" aria-label="Folder actions" px={8}>
                      <Icon name="more" size={18} />
                    </Button>
                  </Menu.Target>
                  <Menu.Dropdown>
                    {moreActions.map((a) => (
                      <Menu.Item key={a.label} onClick={a.onClick}>
                        {a.label}
                      </Menu.Item>
                    ))}
                  </Menu.Dropdown>
                </Menu>
              )}
              {canFolder(level, 'folder.create') && (
                <Button
                  variant="default"
                  leftSection={<Icon name="plus" size={16} />}
                  onClick={() => setCreating(true)}
                >
                  New folder
                </Button>
              )}
              {canUpload && (
                <>
                  <Button variant="default" onClick={() => folderInput.current?.click()}>
                    Upload folder
                  </Button>
                  <Button
                    leftSection={<Icon name="upload" size={16} />}
                    onClick={() => fileInput.current?.click()}
                  >
                    Upload files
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
            </>
          )
        }
      />

      <div className="apc-page-notices">
        <UploadPanel
          items={uploads.items}
          onCancel={uploads.cancel}
          onClear={uploads.clearFinished}
        />
        {noAccess ? null : <ErrorAlert error={folder.error} />}
        <ErrorAlert error={opError} />
        {uploads.folderError && <ErrorAlert error={new Error(uploads.folderError)} />}
        {level === 'none' && (
          <Text c="dimmed" size="sm">
            You can't see the contents of this folder; only the subfolders you have access to are
            listed.
          </Text>
        )}
      </div>

      <div className="apc-page-body">
        <aside className="apc-sheet-tree">
          <FolderTree
            rootId={project.rootFolderId}
            activeId={folderId}
            openIds={path.map((p) => p.id)}
            link={link}
          />
        </aside>
        <div className="apc-page-main" style={{ position: 'relative' }} {...dropHandlers}>
          {dragging && (
            <Overlay color="var(--primary-subtle)" backgroundOpacity={0.9} blur={1} center>
              <Text fw={600} c="var(--primary)">
                Drop files to upload
              </Text>
            </Overlay>
          )}
          {folder.isPending && <Skeleton h={120} m="lg" />}
          {noAccess && (
            <EmptyState title="No folder access yet" icon="lock">
              You haven't been given access to any folder in this project. Ask a project admin.
            </EmptyState>
          )}
          {empty && level !== 'none' && (
            <EmptyState title="This folder is empty" icon="folder">
              {canUpload ? 'Drag files here or use Upload files.' : 'Nothing has been added yet.'}
            </EmptyState>
          )}
          {data && !empty && (
            <table className="apc-list" aria-label="Folder contents">
              <thead>
                <tr>
                  <th className="apc-list-check">
                    {docs.length > 0 && (
                      <Checkbox
                        size="xs"
                        aria-label="Select all files"
                        checked={allSelected}
                        indeterminate={selectedDocs.length > 0 && !allSelected}
                        onChange={(e) =>
                          setSelected(e.currentTarget.checked ? docs.map((d) => d.id) : [])
                        }
                      />
                    )}
                  </th>
                  <th>Name</th>
                  <th>Version</th>
                  {attributes.map((a) => (
                    <th key={a.id}>{a.name}</th>
                  ))}
                  <th>Size</th>
                  <th>Updated</th>
                  <th>View</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {data.folders.map((f) => (
                  <FolderRow
                    key={f.id}
                    folder={f}
                    to={link(f.id)}
                    checked={selectedFolderIds.includes(f.id)}
                    onCheck={(on) =>
                      setSelectedFolderIds((s) => (on ? [...s, f.id] : s.filter((x) => x !== f.id)))
                    }
                    attributeCount={attributes.length}
                    onAction={(a) => {
                      if (a === 'delete') {
                        if (window.confirm(`Delete "${f.name}" and everything in it?`))
                          run(ops.deleteFolder.mutateAsync(f.id));
                      } else
                        setDialog({
                          kind: a === 'rename' ? 'renameFolder' : 'moveFolder',
                          folder: f,
                        });
                    }}
                  />
                ))}
                {docs.map((d) => {
                  const v = d.latestVersion;
                  const active = inspected?.id === d.id;
                  return (
                    <tr
                      key={d.id}
                      data-testid={`doc-${d.name}`}
                      className={
                        active ? 'is-active' : selected.includes(d.id) ? 'is-selected' : undefined
                      }
                    >
                      <td>
                        <Checkbox
                          size="xs"
                          aria-label={`Select ${d.name}`}
                          checked={selected.includes(d.id)}
                          onChange={(e) => {
                            const on = e.currentTarget.checked;
                            setSelected((s) => (on ? [...s, d.id] : s.filter((x) => x !== d.id)));
                          }}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="apc-cell-link"
                          aria-label={`Open ${d.name}`}
                          onClick={() => setInspected({ id: d.id, tab: 'details' })}
                        >
                          <span className="apc-cell-file-icon" aria-hidden>
                            {extOf(d.name)}
                          </span>
                          <span className="apc-cell-file-text">
                            <span className="apc-cell-file-name">{d.name}</span>
                            <span className="apc-cell-file-meta">
                              {d.lock ? `Locked by ${d.lock.by.name}` : v.uploadedBy.name}
                            </span>
                          </span>
                        </button>
                        {d.lock && (
                          <span
                            title={`Locked by ${d.lock.by.name}`}
                            aria-label={`Locked: ${d.lock.by.name}`}
                            role="img"
                          >
                            <Icon name="lock" size={14} />
                          </span>
                        )}
                      </td>
                      <td>
                        <Badge variant="light" size="sm" className="apc-mono">
                          v{v.number}
                        </Badge>
                      </td>
                      {attributes.map((a) => (
                        <td key={a.id} data-testid={`attr-${d.name}-${a.name}`}>
                          <AttributeValue attribute={a} value={d.attributes[a.id]} />
                        </td>
                      ))}
                      <td className="is-mono">{formatBytes(v.sizeBytes)}</td>
                      <td>
                        <Text size="sm">{formatDateTime(v.createdAt)}</Text>
                      </td>
                      <td>
                        <ViewCell doc={d} projectId={project.id} />
                      </td>
                      <td>
                        <div className="apc-row-actions">
                          <DocumentMenu
                            doc={d}
                            level={level}
                            userId={userId}
                            onAction={(a) => {
                              if (a === 'details') setInspected({ id: d.id, tab: 'details' });
                              else if (a === 'activities')
                                setInspected({ id: d.id, tab: 'activity' });
                              else if (a === 'lock' || a === 'unlock')
                                run(
                                  ops.lockDocument.mutateAsync({ id: d.id, locked: a === 'lock' }),
                                );
                              else if (a === 'delete') {
                                if (
                                  window.confirm(
                                    `Delete "${d.name}"? You can restore it from Deleted items.`,
                                  )
                                )
                                  run(ops.deleteDocument.mutateAsync(d.id));
                              } else
                                setDialog({
                                  kind:
                                    a === 'rename'
                                      ? 'renameDoc'
                                      : a === 'move'
                                        ? 'moveDoc'
                                        : 'copyDoc',
                                  doc: d,
                                });
                            }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <BulkBar count={selectionCount} noun="item">
            {downloadCount > 0 && (
              <Button size="xs" variant="subtle" c="var(--sheet)" onClick={() => setZipOpen(true)}>
                Download ({downloadCount})
              </Button>
            )}
            {exportDocs.length > 0 && (
              <Button
                size="xs"
                variant="subtle"
                c="var(--sheet)"
                onClick={() => setExportOpen(true)}
              >
                Export PDF ({exportDocs.length})
              </Button>
            )}
            {editableSelected.length > 0 && attributes.length > 0 && (
              <Button size="xs" variant="subtle" c="var(--sheet)" onClick={() => setBulkOpen(true)}>
                Edit attributes ({editableSelected.length})
              </Button>
            )}
            <Button size="xs" variant="subtle" c="var(--sheet)" onClick={clearSelection}>
              Clear
            </Button>
          </BulkBar>
        </div>
        {inspected && inspectedDoc && (
          <FileInspector
            key={inspectedDoc.id}
            doc={inspectedDoc}
            projectId={project.id}
            projectName={project.name}
            tab={inspected.tab}
            onTab={(tab) => setInspected({ id: inspectedDoc.id, tab })}
            canDownload={canFolder(level, 'document.download')}
            canMakeCurrent={can(inspectedDoc, 'makeCurrent')}
            canSeeActivity={canSeeActivity}
            onClose={() => setInspected(null)}
          />
        )}
      </div>

      <CreateFolderModal parentId={folderId} opened={creating} onClose={() => setCreating(false)} />
      <PdfExportModal
        projectId={project.id}
        documents={exportDocs}
        opened={exportOpen}
        onClose={() => setExportOpen(false)}
        onExported={clearSelection}
      />
      <ZipDownloadModal
        projectId={project.id}
        documents={downloadDocs}
        folders={downloadFolders}
        opened={zipOpen}
        onClose={() => setZipOpen(false)}
        onDownloaded={clearSelection}
      />
      {data && (
        <FolderAttributesModal
          projectId={project.id}
          folderId={folderId}
          folderName={data.folder.name}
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
    </div>
  );
}

function FolderRow({
  folder: f,
  to,
  checked,
  onCheck,
  attributeCount,
  onAction,
}: {
  folder: Folder;
  to: string;
  checked: boolean;
  onCheck: (on: boolean) => void;
  attributeCount: number;
  onAction: (a: 'rename' | 'move' | 'delete') => void;
}) {
  return (
    <tr data-testid={`folder-${f.name}`} className={checked ? 'is-selected' : undefined}>
      <td>
        <Checkbox
          size="xs"
          aria-label={`Select folder ${f.name}`}
          checked={checked}
          onChange={(e) => onCheck(e.currentTarget.checked)}
        />
      </td>
      <td>
        <Link to={to} className="apc-cell-link">
          <span className="apc-cell-file-icon" aria-hidden>
            <Icon name="folder" size={18} />
          </span>
          <span className="apc-cell-file-text">
            <span className="apc-cell-file-name">{f.name}</span>
            <span className="apc-cell-file-meta">Folder · {formatDate(f.createdAt)}</span>
          </span>
        </Link>
      </td>
      <td />
      {Array.from({ length: attributeCount }, (_, i) => (
        <td key={i} />
      ))}
      <td />
      <td />
      <td />
      <td>
        <div className="apc-row-actions">
          <FolderMenu folder={f} onAction={onAction} />
        </div>
      </td>
    </tr>
  );
}

/** PDF'ler doğrudan pdf.js ile, modeller hazır türevle açılır; dönüştürme sürerken durum */
function ViewCell({ doc: d, projectId }: { doc: DocumentItem; projectId: string }) {
  const v = d.latestVersion;
  if (isBrowserViewable(d.name))
    return (
      <Button
        size="compact-xs"
        variant="light"
        component={Link}
        to={`/projects/${projectId}/pdf/${v.id}`}
        aria-label={`View ${d.name}`}
      >
        View
      </Button>
    );
  return (
    <>
      {v.derivatives.map((x) =>
        x.kind === 'fragments' && x.status === 'ready' ? (
          <Button
            key={x.kind}
            size="compact-xs"
            variant="light"
            component={Link}
            to={`/projects/${projectId}/view/${v.id}`}
            aria-label={`View ${d.name}`}
          >
            View
          </Button>
        ) : (
          <Badge key={x.kind} size="sm" variant="dot" color={DERIVATIVE_STATUS[x.status].color}>
            {DERIVATIVE_STATUS[x.status].label}
          </Badge>
        ),
      )}
    </>
  );
}

/** Seçili dosyanın yüzen inspector'ı: ayrıntılar, sürümler, etkinlik */
function FileInspector({
  doc: d,
  projectId,
  projectName,
  tab,
  onTab,
  canDownload,
  canMakeCurrent,
  canSeeActivity,
  onClose,
}: {
  doc: DocumentItem;
  projectId: string;
  projectName: string;
  tab: InspectorTab;
  onTab: (t: InspectorTab) => void;
  canDownload: boolean;
  canMakeCurrent: boolean;
  canSeeActivity: boolean;
  onClose: () => void;
}) {
  const v = d.latestVersion;
  const tabs: { value: InspectorTab; label: string; count?: number }[] = [
    { value: 'details', label: 'Details' },
    { value: 'versions', label: 'Versions', count: v.number },
    ...(canSeeActivity ? [{ value: 'activity' as const, label: 'Activity' }] : []),
  ];
  const current = tabs.some((t) => t.value === tab) ? tab : 'details';
  const viewTo = isBrowserViewable(d.name)
    ? `/projects/${projectId}/pdf/${v.id}`
    : v.derivatives.some((x) => x.kind === 'fragments' && x.status === 'ready')
      ? `/projects/${projectId}/view/${v.id}`
      : null;
  return (
    <Inspector
      label={`File: ${d.name}`}
      eyebrow={`v${v.number} · ${formatBytes(v.sizeBytes)}`}
      title={d.name}
      onClose={onClose}
      tabs={
        <Segmented
          label="File sections"
          size="sm"
          options={tabs}
          value={current}
          onChange={onTab}
        />
      }
      footer={
        viewTo && (
          <Button component={Link} to={viewTo} leftSection={<Icon name="eye" size={16} />}>
            Open
          </Button>
        )
      }
    >
      <Stack gap="sm" pt={4}>
        {current === 'details' && <DocumentDetailsPanel documentId={d.id} />}
        {current === 'versions' && (
          <VersionsPanel
            documentId={d.id}
            canDownload={canDownload}
            canMakeCurrent={canMakeCurrent}
          />
        )}
        {current === 'activity' && (
          <FileActivityPanel document={{ id: d.id, name: d.name }} projectName={projectName} />
        )}
      </Stack>
    </Inspector>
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
          title="Rename file"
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
          title="Rename folder"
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
      const verb = dialog.kind === 'moveDoc' ? 'Move' : 'Copy';
      return (
        <FolderPickerModal
          title={`${verb} "${dialog.doc.name}"`}
          actionLabel={`${verb} here`}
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
          title={`Move "${dialog.folder.name}"`}
          actionLabel="Move here"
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
    <Modal opened={opened} onClose={close} title="New folder">
      <form onSubmit={submit} noValidate>
        <Stack>
          <TextInput
            label="Folder name"
            data-autofocus
            value={name}
            error={error}
            onChange={(e) => setName(e.currentTarget.value)}
          />
          <ErrorAlert error={create.error} />
          <Group justify="flex-end">
            <Button variant="default" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending}>
              Create
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
