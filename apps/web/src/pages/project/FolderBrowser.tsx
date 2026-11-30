import { can, folderNameSchema, type Project } from '@cde/shared';
import {
  Anchor,
  Breadcrumbs,
  Button,
  Group,
  Modal,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
} from '@mantine/core';
import { useState, type FormEvent } from 'react';
import { Link, useOutletContext, useParams } from 'react-router';
import { useCreateFolder, useFolder } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { formatDate } from '../../labels.js';

export function FolderBrowser() {
  const project = useOutletContext<Project>();
  const { folderId = project.rootFolderId } = useParams();
  const folder = useFolder(folderId);
  const [creating, setCreating] = useState(false);
  const link = (id: string) => `/projects/${project.id}/folders/${id}`;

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
        {folder.data && can(folder.data.folder.myRole, 'folder.create') && (
          <Button size="xs" onClick={() => setCreating(true)}>
            Yeni klasör
          </Button>
        )}
      </Group>

      <ErrorAlert error={folder.error} />
      {folder.isPending && <Skeleton h={120} />}
      {folder.data &&
        (folder.data.folders.length === 0 ? (
          <Text c="dimmed">Bu klasör boş.</Text>
        ) : (
          <Table highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Ad</Table.Th>
                <Table.Th>Oluşturulma</Table.Th>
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
                  <Table.Td>{formatDate(f.createdAt)}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        ))}

      <CreateFolderModal parentId={folderId} opened={creating} onClose={() => setCreating(false)} />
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
