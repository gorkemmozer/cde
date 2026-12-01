import { Badge, Button, Drawer, Group, Skeleton, Stack, Table, Text } from '@mantine/core';
import { useDocumentVersions, useDownload } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { DERIVATIVE_STATUS, formatBytes, formatDateTime } from '../../labels.js';

export function VersionsDrawer({
  documentId,
  canDownload,
  onClose,
}: {
  documentId: string | null;
  /** "Yalnızca görüntüle" seviyesinde indirme düğmesi gösterilmez (ADR 0010) */
  canDownload: boolean;
  onClose: () => void;
}) {
  const versions = useDocumentVersions(documentId);
  const download = useDownload();

  return (
    <Drawer
      opened={documentId !== null}
      onClose={onClose}
      position="right"
      size="lg"
      title={versions.data?.document.name ?? 'Sürüm geçmişi'}
    >
      <Stack>
        <ErrorAlert error={versions.error ?? download.error} />
        {versions.isPending && <Skeleton h={120} />}
        {versions.data && (
          <Table aria-label="Sürüm geçmişi">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Sürüm</Table.Th>
                <Table.Th>Yükleyen</Table.Th>
                <Table.Th>Tarih</Table.Th>
                <Table.Th>Boyut</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {versions.data.versions.map((v, i) => (
                <Table.Tr key={v.id} data-testid={`version-${v.number}`}>
                  <Table.Td>
                    <Group gap={4}>
                      <Text fw={600}>v{v.number}</Text>
                      {i === 0 && (
                        <Badge size="xs" variant="light">
                          güncel
                        </Badge>
                      )}
                    </Group>
                    {v.derivatives.map((d) => (
                      <Badge
                        key={d.kind}
                        size="xs"
                        variant="dot"
                        color={DERIVATIVE_STATUS[d.status].color}
                      >
                        {DERIVATIVE_STATUS[d.status].label}
                      </Badge>
                    ))}
                  </Table.Td>
                  <Table.Td>{v.uploadedBy.name}</Table.Td>
                  <Table.Td>{formatDateTime(v.createdAt)}</Table.Td>
                  <Table.Td>{formatBytes(v.sizeBytes)}</Table.Td>
                  <Table.Td>
                    {canDownload && (
                      <Button
                        size="compact-xs"
                        variant="light"
                        loading={download.isPending && download.variables === v.id}
                        onClick={() => download.mutate(v.id)}
                        aria-label={`v${v.number} indir`}
                      >
                        İndir
                      </Button>
                    )}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Stack>
    </Drawer>
  );
}
