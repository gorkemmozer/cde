// Klasör aboneliği ve dosya etkinlikleri (dilim 2.10b, ADR 0021; Forma: Subscribe to Folder, View
// File Activities)
import {
  ACTIVITY_PERIOD_LABELS,
  activityPeriod,
  FILE_ACTIVITY_ACTIONS,
  FILE_ACTIVITY_LABELS,
  fileActivityDetail,
  matchFileActivity,
  neutralizeFormula,
  sortByName,
  type ActivityPeriod,
  type FileActivity,
  type FileActivityAction,
} from '@cde/shared';
import {
  Badge,
  Button,
  Group,
  Modal,
  MultiSelect,
  Radio,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useMemo, useState } from 'react';
import { saveBlob } from '../../api/client.js';
import { useFileActivities, useFolderSubscription } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { formatDateTime } from '../../labels.js';
import { csvTable } from './report-csv.js';

// --- Klasör aboneliği ---

/** Klasör başlığındaki düğme: durumu gösterir, pencereyi açar */
export function SubscriptionButton({
  folderId,
  folderName,
}: {
  folderId: string;
  folderName: string;
}) {
  const { query } = useFolderSubscription(folderId);
  const [open, setOpen] = useState(false);
  const s = query.data;
  const label = s?.own
    ? 'Subscribed'
    : s?.inheritedFrom
      ? 'Subscribed (parent folder)'
      : 'Subscribe';
  return (
    <>
      <Button
        size="xs"
        variant={s?.own || s?.inheritedFrom ? 'light' : 'default'}
        disabled={!s}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      <Modal opened={open} onClose={() => setOpen(false)} title={`Subscription: ${folderName}`}>
        {/* Form açılışta kurulur; kayıt sonrası veri yenilenince yeniden kurulmaz (onSuccess kaybolur) */}
        {open && s && <SubscriptionForm folderId={folderId} onDone={() => setOpen(false)} />}
      </Modal>
    </>
  );
}

function SubscriptionForm({ folderId, onDone }: { folderId: string; onDone: () => void }) {
  const { query, subscribe, unsubscribe } = useFolderSubscription(folderId);
  const s = query.data;
  const [scope, setScope] = useState(s?.own?.includeSubfolders ? 'all' : 'this');
  if (!s) return null;
  return (
    <Stack>
      <Text size="sm">
        You get a notification and an email when files are uploaded to this folder (new versions
        included) or copied into it.
      </Text>
      {s.inheritedFrom && (
        <Text size="sm" c="dimmed">
          You are subscribed to "{s.inheritedFrom.name}" with its subfolders, so you already get
          notifications from this folder.
        </Text>
      )}
      <Radio.Group value={scope} onChange={setScope} label="Scope">
        <Stack gap={6} mt={6}>
          <Radio value="this" label="This folder only" />
          <Radio value="all" label="This folder and all its subfolders" />
        </Stack>
      </Radio.Group>
      <ErrorAlert error={subscribe.error ?? unsubscribe.error} />
      <Group justify="space-between">
        {s.own ? (
          <Button
            variant="subtle"
            color="red"
            loading={unsubscribe.isPending}
            onClick={() => unsubscribe.mutate(undefined, { onSuccess: onDone })}
          >
            Unsubscribe
          </Button>
        ) : (
          <span />
        )}
        <Group>
          <Button variant="default" onClick={onDone}>
            Cancel
          </Button>
          <Button
            loading={subscribe.isPending}
            onClick={() =>
              subscribe.mutate({ includeSubfolders: scope === 'all' }, { onSuccess: onDone })
            }
          >
            {s.own ? 'Save' : 'Subscribe'}
          </Button>
        </Group>
      </Group>
    </Stack>
  );
}

// --- Dosya etkinlikleri ---

const ACTION_OPTIONS = FILE_ACTIVITY_ACTIONS.map((value) => ({
  value,
  label: FILE_ACTIVITY_LABELS[value],
}));
const PERIODS: ActivityPeriod[] = ['week', 'month', 'quarter', 'older'];
const pad = (n: number) => String(n).padStart(2, '0');

/** Ad: "<proje>_file activity_20260113_11.56.06.csv" */
export function activityFileName(projectName: string, now = new Date()) {
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}.${pad(now.getMinutes())}.${pad(now.getSeconds())}`;
  return `${projectName.replace(/[\\/:*?"<>|]/g, '_')}_file activity_${date}_${time}.csv`;
}

export function activityCsv(input: {
  projectName: string;
  fileName: string;
  items: FileActivity[];
  actors: string[];
  actions: FileActivityAction[];
  from: string;
  to: string;
}) {
  const n = neutralizeFormula;
  const all = (xs: string[]) => (xs.length ? xs.map(n).join(', ') : 'All');
  return csvTable([
    ['Project', n(input.projectName)],
    ['File', n(input.fileName)],
    ['User', all(input.actors)],
    ['Activity', all(input.actions.map((a) => FILE_ACTIVITY_LABELS[a]))],
    ['Period', input.from || input.to ? `${input.from || '…'} – ${input.to || '…'}` : 'All'],
    [],
    ['Date', 'Activity', 'User', 'Version', 'Details'],
    ...input.items.map((a) => [
      formatDateTime(a.at),
      FILE_ACTIVITY_LABELS[a.action],
      n(a.actor.name),
      a.versionNumber ? `v${a.versionNumber}` : '',
      n(fileActivityDetail(a)),
    ]),
  ]);
}

/** Dosya etkinlikleri (inspector bölümü): süzgeç, dönemlere göre liste, CSV */
export function FileActivityPanel({
  document,
  projectName,
}: {
  document: { id: string; name: string };
  projectName: string;
}) {
  const list = useFileActivities(document.id);
  const [actors, setActors] = useState<string[]>([]);
  const [actions, setActions] = useState<FileActivityAction[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const items = useMemo(() => list.data?.items ?? [], [list.data]);
  const actorOptions = useMemo(
    () =>
      sortByName(
        [...new Map(items.map((a) => [a.actor.id, a.actor])).values()].map((a) => ({
          ...a,
          value: a.id,
          label: a.name,
        })),
      ),
    [items],
  );
  const shown = items.filter((a) => matchFileActivity(a, { actorIds: actors, actions, from, to }));
  const filtered = actors.length > 0 || actions.length > 0 || !!from || !!to;

  return (
    <Stack>
      <ErrorAlert error={list.error} />
      <Stack gap="xs">
        <MultiSelect
          label="Person"
          data={actorOptions}
          value={actors}
          onChange={setActors}
          clearable
          searchable
        />
        <MultiSelect
          label="Activity"
          data={ACTION_OPTIONS}
          value={actions}
          onChange={(v) => setActions(v as FileActivityAction[])}
          clearable
          searchable
        />
      </Stack>
      <Group grow align="flex-end">
        <TextInput
          label="From"
          type="date"
          value={from}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setFrom(v);
          }}
        />
        <TextInput
          label="To"
          type="date"
          value={to}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setTo(v);
          }}
        />
      </Group>
      <Group justify="space-between">
        <Text size="sm" c="dimmed" data-testid="activity-count">
          {shown.length} {shown.length === 1 ? 'event' : 'events'}
          {list.data?.truncated && ' (most recent only)'}
        </Text>
        <Group gap="xs">
          {filtered && (
            <Button
              size="xs"
              variant="subtle"
              onClick={() => {
                setActors([]);
                setActions([]);
                setFrom('');
                setTo('');
              }}
            >
              Clear filters
            </Button>
          )}
          <Button
            size="xs"
            variant="default"
            disabled={!list.data}
            onClick={() =>
              saveBlob(
                new Blob(
                  [
                    activityCsv({
                      projectName,
                      fileName: document.name,
                      items: shown,
                      actors: actorOptions.filter((a) => actors.includes(a.id)).map((a) => a.name),
                      actions,
                      from,
                      to,
                    }),
                  ],
                  { type: 'text/csv;charset=utf-8' },
                ),
                activityFileName(projectName),
              )
            }
          >
            Export CSV
          </Button>
        </Group>
      </Group>
      {list.isPending && <Skeleton h={160} />}
      {list.data && shown.length === 0 && (
        <Text size="sm" c="dimmed">
          No activity.
        </Text>
      )}
      {PERIODS.map((p) => {
        const group = shown.filter((a) => activityPeriod(a.at) === p);
        if (!group.length) return null;
        return (
          <Stack key={p} gap={4} data-testid={`activity-${p}`}>
            <Title order={6}>{ACTIVITY_PERIOD_LABELS[p]}</Title>
            <Table>
              <Table.Tbody>
                {group.map((a) => (
                  <Table.Tr key={a.id} data-testid="activity">
                    <Table.Td w={150}>
                      <Text size="xs" c="dimmed">
                        {formatDateTime(a.at)}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">
                        <b>{a.actor.name}</b> · {FILE_ACTIVITY_LABELS[a.action]}
                        {a.versionNumber && (
                          <Badge ml={6} size="xs" variant="light" tt="none">
                            v{a.versionNumber}
                          </Badge>
                        )}
                      </Text>
                      {fileActivityDetail(a) && (
                        <Text size="xs" c="dimmed">
                          {fileActivityDetail(a)}
                        </Text>
                      )}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Stack>
        );
      })}
    </Stack>
  );
}
