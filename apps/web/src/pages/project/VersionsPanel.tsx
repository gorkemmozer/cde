import { Badge, Button, Group, Skeleton, Stack, Table, Text } from '@mantine/core';
import { useDocumentVersions, useDownload, useFileOperations } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { DERIVATIVE_STATUS, formatBytes, formatDateTime } from '../../labels.js';

/** Sürüm geçmişi (inspector bölümü): indirme ve önceki sürümü güncel yapma */
export function VersionsPanel({
  documentId,
  canDownload,
  canMakeCurrent,
}: {
  documentId: string;
  /** "View only" seviyesinde indirme düğmesi gösterilmez (ADR 0010) */
  canDownload: boolean;
  /** Önceki sürümü güncel yapma (Düzenle; kilit başkasında değilse – ADR 0011) */
  canMakeCurrent: boolean;
}) {
  const versions = useDocumentVersions(documentId);
  const download = useDownload();
  const { makeCurrent } = useFileOperations();

  return (
    <Stack>
      <ErrorAlert error={versions.error ?? download.error ?? makeCurrent.error} />
      {versions.isPending && <Skeleton h={120} />}
      {versions.data && (
        <Table aria-label="Version history" verticalSpacing="xs">
          <Table.Tbody>
            {versions.data.versions.map((v, i) => (
              <Table.Tr key={v.id} data-testid={`version-${v.number}`}>
                <Table.Td>
                  <Group gap={6}>
                    <Text fw={600} className="apc-mono">
                      v{v.number}
                    </Text>
                    {i === 0 && (
                      <Badge size="xs" variant="light">
                        Current
                      </Badge>
                    )}
                  </Group>
                  <Text size="xs" c="dimmed">
                    {v.uploadedBy.name} · {formatDateTime(v.createdAt)} ·{' '}
                    <span className="apc-mono">{formatBytes(v.sizeBytes)}</span>
                  </Text>
                  {v.restoredFromNumber !== null && (
                    <Text size="xs" c="dimmed">
                      From v{v.restoredFromNumber}
                    </Text>
                  )}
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
                <Table.Td align="right">
                  <Group gap={4} justify="flex-end" wrap="nowrap">
                    {canDownload && (
                      <Button
                        size="compact-xs"
                        variant="light"
                        loading={download.isPending && download.variables === v.id}
                        onClick={() => download.mutate(v.id)}
                        aria-label={`Download v${v.number}`}
                      >
                        Download
                      </Button>
                    )}
                    {canMakeCurrent && i > 0 && (
                      <Button
                        size="compact-xs"
                        variant="subtle"
                        loading={makeCurrent.isPending && makeCurrent.variables === v.id}
                        onClick={() => makeCurrent.mutate(v.id)}
                        aria-label={`Make v${v.number} current`}
                      >
                        Make current
                      </Button>
                    )}
                  </Group>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
    </Stack>
  );
}
