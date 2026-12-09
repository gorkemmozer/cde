import { isBrowserViewable, type Rfi, type RfiReference } from '@cde/shared';
import { Anchor, Button, Group, Modal, Stack, Table, Text, TextInput } from '@mantine/core';
import { Icon } from '../../../components/Icon.js';
import { useState } from 'react';
import { Link } from 'react-router';
import { useProjectSearch, useRfiMutations } from '../../../api/hooks.js';
import { ErrorAlert } from '../../../components/ErrorAlert.js';

/** Dosyanın açılacağı yer: PDF görüntüleyicide son sürüm, diğerleri klasöründe */
export function referenceLink(projectId: string, r: RfiReference): string {
  return isBrowserViewable(r.name) && r.latestVersionId
    ? `/projects/${projectId}/pdf/${r.latestVersionId}`
    : `/projects/${projectId}/folders/${r.folderId}`;
}

/**
 * Bağlı proje dosyaları (3.1c): yalnızca görebildiği dosyalar listelenir (API süzer); bağlayan
 * ya da RFI yöneticisi kaldırır. Dosya proje aramasıyla seçilir.
 */
export function References({
  projectId,
  rfi,
  references,
  myId,
}: {
  projectId: string;
  rfi: Rfi;
  references: RfiReference[];
  myId: string | null;
}) {
  const m = useRfiMutations(projectId);
  const [picking, setPicking] = useState(false);
  const open = rfi.status !== 'closed' && rfi.status !== 'void';
  return (
    <Stack gap="xs" data-testid="rfi-references">
      <Group justify="space-between">
        <Text fw={600} size="sm">
          Linked files
        </Text>
        {rfi.can.attach && (
          <Button size="xs" variant="light" onClick={() => setPicking(true)}>
            Link a file
          </Button>
        )}
      </Group>
      <ErrorAlert error={m.removeReference.error} />
      {references.length === 0 && (
        <Text size="sm" c="dimmed">
          No linked files.
        </Text>
      )}
      {references.map((r) => (
        <Group key={r.id} gap="xs" data-testid={`rfi-reference-${r.name}`}>
          <Anchor component={Link} to={referenceLink(projectId, r)} size="sm">
            <Icon name="file" size={14} /> {r.name}
          </Anchor>
          {r.latestVersionNumber !== null && (
            <Text size="xs" c="dimmed">
              v{r.latestVersionNumber}
            </Text>
          )}
          {((r.createdBy.id === myId && rfi.can.attach) || (rfi.can.manage && open)) && (
            <Button
              size="compact-xs"
              variant="subtle"
              color="red"
              aria-label={`Unlink ${r.name}`}
              loading={m.removeReference.isPending}
              onClick={() => m.removeReference.mutate({ id: rfi.id, refId: r.id })}
            >
              Unlink
            </Button>
          )}
        </Group>
      ))}
      {picking && (
        <PickDocument
          projectId={projectId}
          linked={references.map((r) => r.documentId)}
          onClose={() => setPicking(false)}
          onPick={(documentId) =>
            m.addReference.mutate(
              { id: rfi.id, documentId },
              { onSuccess: () => setPicking(false) },
            )
          }
          error={m.addReference.error}
          pending={m.addReference.isPending}
        />
      )}
    </Stack>
  );
}

function PickDocument({
  projectId,
  linked,
  onClose,
  onPick,
  error,
  pending,
}: {
  projectId: string;
  linked: string[];
  onClose: () => void;
  onPick: (documentId: string) => void;
  error: unknown;
  pending: boolean;
}) {
  const [q, setQ] = useState('');
  const search = useProjectSearch(projectId, { q: q.trim().length >= 2 ? q.trim() : '' });
  const docs = search.data?.documents ?? [];
  return (
    <Modal opened onClose={onClose} title="Link a file" size="lg">
      <Stack>
        <TextInput
          label="Search files"
          placeholder="At least 2 characters"
          data-autofocus
          value={q}
          onChange={(e) => {
            const value = e.currentTarget.value;
            setQ(value);
          }}
        />
        <ErrorAlert error={error ?? search.error} />
        {search.data && docs.length === 0 && (
          <Text size="sm" c="dimmed">
            No files found.
          </Text>
        )}
        {docs.length > 0 && (
          <Table>
            <Table.Tbody>
              {docs.map(({ document: d, path }) => (
                <Table.Tr key={d.id} data-testid={`pick-${d.name}`}>
                  <Table.Td>
                    <Text size="sm">
                      <Icon name="file" size={14} /> {d.name}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {path.map((p) => p.name).join(' / ')}
                    </Text>
                  </Table.Td>
                  <Table.Td w={90}>
                    <Button
                      size="compact-xs"
                      disabled={linked.includes(d.id)}
                      loading={pending}
                      onClick={() => onPick(d.id)}
                    >
                      {linked.includes(d.id) ? 'Linked' : 'Link'}
                    </Button>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Stack>
    </Modal>
  );
}
