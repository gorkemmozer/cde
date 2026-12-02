import { Badge, Button, Group, Paper, Stack, Text } from '@mantine/core';
import { MARKUP_KIND_LABELS, type Markup } from '@cde/shared';

/** Seçili işaretlemenin bilgisi ve işlemleri (yayımla, yayımdan kaldır, sil) */
export function MarkupPanel({
  markup,
  pending,
  onPublish,
  onDelete,
}: {
  markup: Markup;
  pending: boolean;
  onPublish: (published: boolean) => void;
  onDelete: () => void;
}) {
  const temp = markup.id.startsWith('tmp-');
  return (
    <Paper withBorder shadow="sm" p="xs" w={260} data-testid="markup-panel">
      <Stack gap={6}>
        <Group justify="space-between" gap={4}>
          <Text size="sm" fw={600}>
            {MARKUP_KIND_LABELS[markup.shape.kind]}
          </Text>
          <Badge size="sm" variant="light" tt="none" color={markup.published ? 'green' : 'gray'}>
            {markup.published ? 'Yayımlandı' : 'Yalnızca siz görüyorsunuz'}
          </Badge>
        </Group>
        <Text size="xs" c="dimmed">
          {markup.createdBy.name} · {new Date(markup.createdAt).toLocaleString('tr-TR')}
        </Text>
        {!temp && (
          <Group gap={6}>
            {markup.can.publish && (
              <Button size="compact-xs" loading={pending} onClick={() => onPublish(true)}>
                Yayımla
              </Button>
            )}
            {markup.can.unpublish && (
              <Button
                size="compact-xs"
                variant="default"
                loading={pending}
                onClick={() => onPublish(false)}
              >
                Yayımdan kaldır
              </Button>
            )}
            {markup.can.delete && (
              <Button size="compact-xs" color="red" variant="light" onClick={onDelete}>
                Sil
              </Button>
            )}
          </Group>
        )}
        {markup.can.edit && (
          <Text size="xs" c="dimmed">
            Sürükleyerek taşıyın, köşelerden boyutlandırın
            {markup.shape.kind === 'text' ? '; metni çift tıklayarak düzenleyin' : ''}. Renk ve
            kalınlık seçimi bu işaretlemeye de uygulanır.
          </Text>
        )}
      </Stack>
    </Paper>
  );
}
