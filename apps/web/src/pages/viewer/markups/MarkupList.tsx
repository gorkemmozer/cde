import {
  Badge,
  Checkbox,
  Group,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Text,
  UnstyledButton,
} from '@mantine/core';
import { MARKUP_KIND_LABELS, MARKUP_KINDS, sortByName, type Markup } from '@cde/shared';
import { ViewerCard } from '../../../components/apc/Viewer.js';
import { formatDateTime } from '../../../labels.js';

export interface MarkupFilter {
  /** all: yayımlanmış + benim taslaklarım; published / mine: yalnızca o */
  show: 'all' | 'published' | 'mine';
  author: string | null;
  kind: Markup['shape']['kind'] | null;
  hidden: boolean;
}

export const DEFAULT_MARKUP_FILTER: MarkupFilter = {
  show: 'all',
  author: null,
  kind: null,
  hidden: false,
};

/** Süzgece uyan işaretlemeler; görüntüleyicide de yalnızca bunlar çizilir (Forma gibi) */
export function filterMarkups(items: Markup[], f: MarkupFilter, meId: string | undefined) {
  if (f.hidden) return [];
  return items.filter(
    (m) =>
      (f.show === 'all' ||
        (f.show === 'published' ? m.published : !m.published && m.createdBy.id === meId)) &&
      (!f.author || m.createdBy.id === f.author) &&
      (!f.kind || m.shape.kind === f.kind),
  );
}

/** Dosyanın (bu sürümün) işaretleme listesi: süzgeç, sayfa, tür, oluşturan, tarih */
export function MarkupList({
  items,
  filter,
  onFilter,
  meId,
  selectedId,
  onPick,
  onClose,
}: {
  items: Markup[];
  filter: MarkupFilter;
  onFilter: (f: MarkupFilter) => void;
  meId: string | undefined;
  selectedId: string | null;
  onPick: (m: Markup) => void;
  onClose: () => void;
}) {
  const authors = sortByName([
    ...new Map(items.map((m) => [m.createdBy.id, m.createdBy])).values(),
  ]);
  const shown = filterMarkups(items, { ...filter, hidden: false }, meId);
  return (
    <ViewerCard title="Markups" onClose={onClose} width={320}>
      <Stack gap={6}>
        <SegmentedControl
          size="xs"
          fullWidth
          value={filter.show}
          onChange={(v) => onFilter({ ...filter, show: v as MarkupFilter['show'] })}
          data={[
            { value: 'all', label: 'All' },
            { value: 'published', label: 'Published' },
            { value: 'mine', label: 'My drafts' },
          ]}
        />
        <Group gap={6} grow>
          <Select
            size="xs"
            aria-label="Created by"
            placeholder="Created by"
            clearable
            value={filter.author}
            onChange={(v) => onFilter({ ...filter, author: v })}
            data={authors.map((a) => ({ value: a.id, label: a.name }))}
          />
          <Select
            size="xs"
            aria-label="Type"
            placeholder="Type"
            clearable
            value={filter.kind}
            onChange={(v) => onFilter({ ...filter, kind: v as MarkupFilter['kind'] })}
            data={MARKUP_KINDS.map((k) => ({ value: k, label: MARKUP_KIND_LABELS[k] }))}
          />
        </Group>
        <Checkbox
          size="xs"
          label="Hide on sheet"
          checked={filter.hidden}
          onChange={(e) => {
            const hidden = e.currentTarget.checked;
            onFilter({ ...filter, hidden });
          }}
        />
        <ScrollArea.Autosize mah={360}>
          <Stack gap={2}>
            {shown.length === 0 && (
              <Text size="sm" c="dimmed">
                No markups.
              </Text>
            )}
            {shown.map((m) => (
              <UnstyledButton
                key={m.id}
                data-testid="markup-row"
                aria-current={m.id === selectedId}
                p={4}
                style={{
                  borderRadius: 4,
                  background: m.id === selectedId ? 'var(--surface-selected)' : undefined,
                }}
                onClick={() => onPick(m)}
              >
                <Group gap={6} wrap="nowrap">
                  <Text size="sm" fw={600}>
                    {MARKUP_KIND_LABELS[m.shape.kind]}
                  </Text>
                  <Text size="xs" c="dimmed">
                    p.{m.page}
                  </Text>
                  <Text size="xs" truncate style={{ flex: 1 }}>
                    {m.createdBy.name}
                  </Text>
                  {!m.published && (
                    <Badge size="xs" variant="light" color="gray" tt="none">
                      Draft
                    </Badge>
                  )}
                  {m.issue && (
                    <Badge size="xs" variant="light" tt="none">
                      #{m.issue.number}
                    </Badge>
                  )}
                </Group>
                <Text size="xs" c="dimmed">
                  {formatDateTime(m.createdAt)}
                </Text>
              </UnstyledButton>
            ))}
          </Stack>
        </ScrollArea.Autosize>
      </Stack>
    </ViewerCard>
  );
}
