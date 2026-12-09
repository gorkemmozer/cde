import { Anchor, Badge, Button, Group, Stack, Text } from '@mantine/core';
import { formatDateTime } from '../../../labels.js';
import { MARKUP_KIND_LABELS, type Markup } from '@cde/shared';

/** Seçili işaretlemenin bilgisi ve işlemleri (yayımla, yayımdan kaldır, sil) */
export function MarkupPanel({
  markup,
  pending,
  onPublish,
  onDelete,
  onCreateIssue,
  onOpenIssue,
}: {
  markup: Markup;
  pending: boolean;
  onPublish: (published: boolean) => void;
  onDelete: () => void;
  /** Verilmişse "Create issue" gösterilir (Issue açma yetkisi ve düzenlenebilir işaretleme) */
  onCreateIssue?: (() => void) | undefined;
  onOpenIssue: (issueId: string) => void;
}) {
  const temp = markup.id.startsWith('tmp-');
  return (
    <section
      className="apc-viewer-card apc-markup-panel"
      data-testid="markup-panel"
      aria-label="Selected markup"
    >
      <Stack gap={6}>
        <Group justify="space-between" gap={4}>
          <Text size="sm" fw={600}>
            {MARKUP_KIND_LABELS[markup.shape.kind]}
          </Text>
          <Badge size="sm" variant="light" tt="none" color={markup.published ? 'green' : 'gray'}>
            {markup.published ? 'Published' : 'Only you can see this'}
          </Badge>
        </Group>
        <Text size="xs" c="dimmed">
          {markup.createdBy.name} · {formatDateTime(markup.createdAt)}
        </Text>
        {markup.issue && (
          <Anchor
            component="button"
            type="button"
            size="sm"
            ta="left"
            onClick={() => markup.issue && onOpenIssue(markup.issue.id)}
          >
            Issue #{markup.issue.number}: {markup.issue.title}
          </Anchor>
        )}
        {!temp && (
          <Group gap={6}>
            {markup.can.publish && (
              <Button size="compact-xs" loading={pending} onClick={() => onPublish(true)}>
                Publish
              </Button>
            )}
            {markup.can.unpublish && (
              <Button
                size="compact-xs"
                variant="default"
                loading={pending}
                onClick={() => onPublish(false)}
              >
                Unpublish
              </Button>
            )}
            {onCreateIssue && !markup.issue && markup.can.edit && (
              <Button size="compact-xs" variant="light" onClick={onCreateIssue}>
                Create issue
              </Button>
            )}
            {markup.can.delete && (
              <Button size="compact-xs" color="red" variant="light" onClick={onDelete}>
                Delete
              </Button>
            )}
          </Group>
        )}
        {markup.can.edit && (
          <Text size="xs" c="dimmed">
            Drag to move, resize from the corners
            {markup.shape.kind === 'text' ? ', double-click to edit the text' : ''}. Colour and line
            width choices apply to this markup too.
          </Text>
        )}
      </Stack>
    </section>
  );
}
