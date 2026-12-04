// Proje işlem kaydı (dilim 2.11a, ADR 0025): proje yöneticisine; süzgeç, sayfalama, CSV
import {
  ACTIVITY_CATEGORIES,
  ACTIVITY_CATEGORY_LABELS,
  canProject,
  type ActivityCategory,
  type ActivityLogQuery,
  type Project,
} from '@cde/shared';
import {
  Badge,
  Button,
  Group,
  MultiSelect,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useState } from 'react';
import { useOutletContext } from 'react-router';
import { useActivityExport, useActivityLog } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { formatDateTime } from '../../labels.js';

const CATEGORY_OPTIONS = ACTIVITY_CATEGORIES.map((value) => ({
  value,
  label: ACTIVITY_CATEGORY_LABELS[value],
}));

export function ActivityLogPage() {
  const project = useOutletContext<Project>();
  const [actors, setActors] = useState<string[]>([]);
  const [categories, setCategories] = useState<ActivityCategory[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const filter: ActivityLogQuery = {
    ...(actors.length ? { actors: actors.join(',') } : {}),
    ...(categories.length ? { categories: categories.join(',') } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
  const log = useActivityLog(project.id, filter);
  const exporter = useActivityExport(project.id);
  const items = log.data?.pages.flatMap((p) => p.items) ?? [];
  const people = log.data?.pages[0]?.actors ?? [];

  if (!canProject(project, 'project.manage'))
    return <Text c="dimmed">İşlem kaydını yalnızca proje yöneticisi görür.</Text>;

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={4}>İşlem kaydı</Title>
        <Button
          size="xs"
          variant="default"
          loading={exporter.isPending}
          onClick={() => exporter.mutate(filter)}
        >
          Dışa aktar (CSV)
        </Button>
      </Group>
      <Group grow align="flex-end">
        <MultiSelect
          label="Kişi"
          data={people.map((p) => ({ value: p.id, label: p.name }))}
          value={actors}
          onChange={setActors}
          searchable
          clearable
        />
        <MultiSelect
          label="Kategori"
          data={CATEGORY_OPTIONS}
          value={categories}
          onChange={(v) => setCategories(v as ActivityCategory[])}
          searchable
          clearable
        />
        <TextInput
          label="Başlangıç"
          type="date"
          value={from}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setFrom(v);
          }}
        />
        <TextInput
          label="Bitiş"
          type="date"
          value={to}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setTo(v);
          }}
        />
      </Group>
      <ErrorAlert error={log.error ?? exporter.error} />
      {log.isPending && <Skeleton h={200} />}
      {log.data && items.length === 0 && <Text c="dimmed">Kayıt yok.</Text>}
      {items.length > 0 && (
        <Table striped data-testid="activity-log">
          <Table.Thead>
            <Table.Tr>
              <Table.Th w={160}>Tarih</Table.Th>
              <Table.Th>Kişi</Table.Th>
              <Table.Th>Eylem</Table.Th>
              <Table.Th>Hedef</Table.Th>
              <Table.Th>Ayrıntı</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {items.map((i) => (
              <Table.Tr key={i.id} data-testid="activity-row">
                <Table.Td>
                  <Text size="xs">{formatDateTime(i.at)}</Text>
                </Table.Td>
                <Table.Td>{i.actor.name}</Table.Td>
                <Table.Td>
                  <Group gap={6} wrap="nowrap">
                    <Text size="sm">{i.label}</Text>
                    {i.category && (
                      <Badge size="xs" variant="light" tt="none">
                        {ACTIVITY_CATEGORY_LABELS[i.category]}
                      </Badge>
                    )}
                  </Group>
                </Table.Td>
                <Table.Td>{i.target ?? '—'}</Table.Td>
                <Table.Td>
                  <Text size="xs" c="dimmed">
                    {i.details ?? ''}
                  </Text>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      {log.hasNextPage && (
        <Group justify="center">
          <Button
            variant="default"
            loading={log.isFetchingNextPage}
            onClick={() => void log.fetchNextPage()}
          >
            Daha fazla göster
          </Button>
        </Group>
      )}
    </Stack>
  );
}
