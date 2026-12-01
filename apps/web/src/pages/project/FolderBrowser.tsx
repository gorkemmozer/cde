import { canFolder, folderNameSchema, type Project } from '@cde/shared';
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
import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Link, useOutletContext, useParams } from 'react-router';
import { ApiError } from '../../api/client.js';
import { useCreateFolder, useFolder } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { DERIVATIVE_STATUS, formatBytes, formatDate, formatDateTime } from '../../labels.js';
import { useUploads } from '../../upload/useUploads.js';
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
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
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
          uploads.add([...e.dataTransfer.files]);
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
                      {/* PDF'ler dönüştürülmeden doğrudan pdf.js ile açılır */}
                      {(v.contentType === 'application/pdf' || /\.pdf$/i.test(d.name)) && (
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
        onClose={() => setHistoryOf(null)}
      />
    </Stack>
  );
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
