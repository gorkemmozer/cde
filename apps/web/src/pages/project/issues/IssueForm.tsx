import {
  ACTIVE_ISSUE_STATUSES,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  ISSUE_STATUS_LABELS,
  type Issue,
  type IssuePriority,
  type IssueStatus,
  type PrincipalRef,
} from '@cde/shared';
import {
  Button,
  Group,
  MultiSelect,
  Select,
  SimpleGrid,
  Stack,
  Textarea,
  TextInput,
} from '@mantine/core';
import { useState, type FormEvent } from 'react';
import { useIssueTypes } from '../../../api/hooks.js';
import { ErrorAlert } from '../../../components/ErrorAlert.js';
import { fromRef, toRef, usePrincipalOptions } from './principals.js';

export interface IssueFormValues {
  title: string;
  description: string;
  typeId: string;
  status: Exclude<IssueStatus, 'draft'>;
  priority: IssuePriority | null;
  assignee: PrincipalRef | null;
  watchers: PrincipalRef[];
  startDate: string | null;
  dueDate: string | null;
  locationDetail: string;
}

const STATUS_OPTIONS = ACTIVE_ISSUE_STATUSES.filter((s) => s !== 'draft').map((value) => ({
  value,
  label: ISSUE_STATUS_LABELS[value],
}));
const PRIORITY_OPTIONS = ISSUE_PRIORITIES.map((value) => ({
  value,
  label: ISSUE_PRIORITY_LABELS[value],
}));

/** Yeni Issue ve düzenleme formu. Oluştururken "Taslak kaydet" ve "Oluştur" düğmeleri */
export function IssueForm({
  projectId,
  issue,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  projectId: string;
  /** Düzenlenen Issue; yoksa yeni */
  issue?: Issue;
  pending: boolean;
  error: unknown;
  onSubmit: (values: IssueFormValues, draft: boolean) => void;
  onCancel: () => void;
}) {
  const types = useIssueTypes(projectId);
  const principals = usePrincipalOptions(projectId);
  const [v, setV] = useState<IssueFormValues>({
    title: issue?.title ?? '',
    description: issue?.description ?? '',
    typeId: issue?.type.id ?? '',
    status: issue && issue.status !== 'draft' ? issue.status : 'open',
    priority: issue?.priority ?? null,
    assignee: issue?.assignee ?? null,
    watchers: issue?.watchers ?? [],
    startDate: issue?.startDate ?? null,
    dueDate: issue?.dueDate ?? null,
    locationDetail: issue?.locationDetail ?? '',
  });
  const [invalid, setInvalid] = useState<string>();
  const set = <K extends keyof IssueFormValues>(k: K, value: IssueFormValues[K]) =>
    setV((old) => ({ ...old, [k]: value }));

  // Pasif tipler yeni kayıtta seçilemez; düzenlemede mevcut tip listede kalır
  const typeOptions = (types.data ?? [])
    .map((c) => ({
      group: c.name,
      items: c.types
        .filter((t) => (t.active && c.active) || t.id === issue?.type.id)
        .map((t) => ({ value: t.id, label: t.name })),
    }))
    .filter((g) => g.items.length > 0);

  const submit = (draft: boolean) => (e?: FormEvent) => {
    e?.preventDefault();
    if (!v.title.trim()) return setInvalid('Başlık boş olamaz');
    if (!v.typeId) return setInvalid('Tip seçin');
    setInvalid(undefined);
    onSubmit(v, draft);
  };

  return (
    <form onSubmit={submit(false)} noValidate>
      <Stack>
        <TextInput
          label="Başlık"
          withAsterisk
          data-autofocus
          value={v.title}
          onChange={(e) => {
            const value = e.currentTarget.value;
            set('title', value);
          }}
        />
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <Select
            label="Tip"
            withAsterisk
            aria-label="Issue tipi"
            data={typeOptions}
            value={v.typeId || null}
            onChange={(t) => set('typeId', t ?? '')}
            searchable
            placeholder="Seçin"
          />
          {!issue && (
            <Select
              label="Durum"
              aria-label="Issue durumu"
              data={STATUS_OPTIONS}
              value={v.status}
              allowDeselect={false}
              onChange={(s) => s && set('status', s as IssueFormValues['status'])}
            />
          )}
          <Select
            label="Atanan"
            aria-label="Atanan"
            data={principals}
            value={v.assignee ? fromRef(v.assignee) : null}
            onChange={(a) => set('assignee', a ? toRef(a) : null)}
            searchable
            clearable
            placeholder="Atanmadı"
          />
          <MultiSelect
            label="İzleyiciler"
            aria-label="İzleyiciler"
            data={principals}
            value={v.watchers.map(fromRef)}
            onChange={(w) => set('watchers', w.map(toRef))}
            searchable
          />
          <Select
            label="Öncelik"
            aria-label="Öncelik"
            data={PRIORITY_OPTIONS}
            value={v.priority}
            onChange={(p) => set('priority', (p as IssuePriority | null) ?? null)}
            clearable
            placeholder="Yok"
          />
          <TextInput
            label="Konum ayrıntısı"
            value={v.locationDetail}
            onChange={(e) => {
              const value = e.currentTarget.value;
              set('locationDetail', value);
            }}
          />
          <TextInput
            label="Başlangıç"
            type="date"
            value={v.startDate ?? ''}
            onChange={(e) => {
              const value = e.currentTarget.value;
              set('startDate', value || null);
            }}
          />
          <TextInput
            label="Termin"
            type="date"
            value={v.dueDate ?? ''}
            onChange={(e) => {
              const value = e.currentTarget.value;
              set('dueDate', value || null);
            }}
          />
        </SimpleGrid>
        <Textarea
          label="Açıklama"
          autosize
          minRows={3}
          value={v.description}
          onChange={(e) => {
            const value = e.currentTarget.value;
            set('description', value);
          }}
        />
        <ErrorAlert error={invalid ? new Error(invalid) : error} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onCancel}>
            Vazgeç
          </Button>
          {!issue && (
            <Button variant="light" loading={pending} onClick={() => submit(true)()}>
              Taslak kaydet
            </Button>
          )}
          <Button type="submit" loading={pending}>
            {issue ? 'Kaydet' : 'Oluştur'}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

/** Formdaki değerlerden yalnızca değişenleri (düzenleme isteği için) */
export function changedFields(issue: Issue, v: IssueFormValues) {
  const out: Record<string, unknown> = {};
  const cmp = (k: string, a: unknown, b: unknown) => {
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) out[k] = b;
  };
  cmp('title', issue.title, v.title.trim());
  cmp('description', issue.description ?? '', v.description.trim());
  cmp('typeId', issue.type.id, v.typeId);
  cmp('priority', issue.priority, v.priority);
  cmp(
    'assignee',
    issue.assignee && {
      principalType: issue.assignee.principalType,
      principalId: issue.assignee.principalId,
    },
    v.assignee,
  );
  cmp('watchers', issue.watchers.map(fromRef).sort(), v.watchers.map(fromRef).sort());
  if ('watchers' in out) out.watchers = v.watchers;
  cmp('startDate', issue.startDate, v.startDate);
  cmp('dueDate', issue.dueDate, v.dueDate);
  cmp('locationDetail', issue.locationDetail ?? '', v.locationDetail.trim());
  if ('description' in out) out.description = v.description.trim() || null;
  if ('locationDetail' in out) out.locationDetail = v.locationDetail.trim() || null;
  return out;
}
