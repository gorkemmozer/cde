import {
  Badge,
  Checkbox,
  Group,
  Paper,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Text,
  UnstyledButton,
} from '@mantine/core';
import { MARKUP_KIND_LABELS, MARKUP_KINDS, sortByName, type Markup } from '@cde/shared';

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
}: {
  items: Markup[];
  filter: MarkupFilter;
  onFilter: (f: MarkupFilter) => void;
  meId: string | undefined;
  selectedId: string | null;
  onPick: (m: Markup) => void;
}) {
  const authors = sortByName([
    ...new Map(items.map((m) => [m.createdBy.id, m.createdBy])).values(),
  ]);
  const shown = filterMarkups(items, { ...filter, hidden: false }, meId);
  return (
    <Paper withBorder shadow="md" p="xs" w={320} aria-label="İşaretlemeler">
      <Stack gap={6}>
        <SegmentedControl
          size="xs"
          fullWidth
          value={filter.show}
          onChange={(v) => onFilter({ ...filter, show: v as MarkupFilter['show'] })}
          data={[
            { value: 'all', label: 'Tümü' },
            { value: 'published', label: 'Yayımlanmış' },
            { value: 'mine', label: 'Taslaklarım' },
          ]}
        />
        <Group gap={6} grow>
          <Select
            size="xs"
            aria-label="Oluşturan"
            placeholder="Oluşturan"
            clearable
            value={filter.author}
            onChange={(v) => onFilter({ ...filter, author: v })}
            data={authors.map((a) => ({ value: a.id, label: a.name }))}
          />
          <Select
            size="xs"
            aria-label="Tür"
            placeholder="Tür"
            clearable
            value={filter.kind}
            onChange={(v) => onFilter({ ...filter, kind: v as MarkupFilter['kind'] })}
            data={MARKUP_KINDS.map((k) => ({ value: k, label: MARKUP_KIND_LABELS[k] }))}
          />
        </Group>
        <Checkbox
          size="xs"
          label="Paftada gizle"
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
                İşaretleme yok.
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
                  background: m.id === selectedId ? 'var(--mantine-color-blue-light)' : undefined,
                }}
                onClick={() => onPick(m)}
              >
                <Group gap={6} wrap="nowrap">
                  <Text size="sm" fw={600}>
                    {MARKUP_KIND_LABELS[m.shape.kind]}
                  </Text>
                  <Text size="xs" c="dimmed">
                    s.{m.page}
                  </Text>
                  <Text size="xs" truncate style={{ flex: 1 }}>
                    {m.createdBy.name}
                  </Text>
                  {!m.published && (
                    <Badge size="xs" variant="light" color="gray" tt="none">
                      Taslak
                    </Badge>
                  )}
                  {m.issue && (
                    <Badge size="xs" variant="light" tt="none">
                      #{m.issue.number}
                    </Badge>
                  )}
                </Group>
                <Text size="xs" c="dimmed">
                  {new Date(m.createdAt).toLocaleString('tr-TR')}
                </Text>
              </UnstyledButton>
            ))}
          </Stack>
        </ScrollArea.Autosize>
      </Stack>
    </Paper>
  );
}
