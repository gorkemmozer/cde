import { Button, CloseButton, Group, Paper, Progress, Stack, Text } from '@mantine/core';
import { formatBytes } from '../../labels.js';
import type { UploadItem } from '../../upload/useUploads.js';

const STATUS_TEXT: Record<UploadItem['status'], string> = {
  queued: 'Queued',
  uploading: 'Uploading',
  done: 'Uploaded',
  error: 'Failed',
  canceled: 'Cancelled',
};

export function UploadPanel({
  items,
  onCancel,
  onClear,
}: {
  items: UploadItem[];
  onCancel: (key: string) => void;
  onClear: () => void;
}) {
  if (items.length === 0) return null;
  const active = (i: UploadItem) => i.status === 'uploading' || i.status === 'queued';
  const finished = items.some((i) => !active(i));
  const done = items.filter((i) => i.status === 'done').length;
  return (
    <Paper withBorder p="sm" aria-label="Uploads">
      <Stack gap="xs">
        <Group justify="space-between">
          <Text fw={600} size="sm">
            Uploads{' '}
            <Text span c="dimmed" size="xs">
              {done} / {items.length}
            </Text>
          </Text>
          {finished && (
            <Button size="compact-xs" variant="subtle" onClick={onClear}>
              Clear finished
            </Button>
          )}
        </Group>
        {items.map((i) => {
          const pct = i.size ? Math.round((i.uploaded / i.size) * 100) : 100;
          return (
            <div key={i.key} data-testid={`upload-${i.name}`} data-status={i.status}>
              <Group justify="space-between" wrap="nowrap" gap="xs">
                <Text size="sm" truncate>
                  {i.name}
                  {i.newVersion && (
                    <Text span c="dimmed" size="xs">
                      {' '}
                      · new version
                    </Text>
                  )}
                </Text>
                <Group gap="xs" wrap="nowrap">
                  <Text size="xs" c={i.status === 'error' ? 'red' : 'dimmed'}>
                    {i.status === 'uploading'
                      ? `${formatBytes(i.uploaded)} / ${formatBytes(i.size)} · ${pct}%`
                      : (i.error ?? STATUS_TEXT[i.status])}
                  </Text>
                  {active(i) && (
                    <CloseButton
                      size="sm"
                      aria-label={`Cancel upload of ${i.name}`}
                      onClick={() => onCancel(i.key)}
                    />
                  )}
                </Group>
              </Group>
              <Progress
                value={pct}
                size="sm"
                mt={4}
                color={
                  i.status === 'error'
                    ? 'red'
                    : i.status === 'done'
                      ? 'green'
                      : i.status === 'canceled'
                        ? 'gray'
                        : 'blue'
                }
                animated={i.status === 'uploading'}
              />
            </div>
          );
        })}
      </Stack>
    </Paper>
  );
}
