import {
  EMPTY_TYPE_FIELDS,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  ISSUE_STATUS_LABELS,
  missingRequiredFields,
  requiredFieldsMessage,
  type CustomValue,
  type Issue,
  type IssueConfig,
  type IssueFieldValues,
  type IssuePriority,
  type IssueStandardField,
  type IssueTemplate,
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
import { useIssueConfig, useLocations } from '../../../api/hooks.js';
import { locationOptions } from '../Locations.js';
import { ErrorAlert } from '../../../components/ErrorAlert.js';
import { CustomFieldInput } from './fields.js';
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
  locationId: string | null;
  locationDetail: string;
  rootCauseId: string | null;
  /** Özel alan değerleri; boşaltılan null */
  custom: Record<string, CustomValue | null>;
}

const PRIORITY_OPTIONS = ISSUE_PRIORITIES.map((value) => ({
  value,
  label: ISSUE_PRIORITY_LABELS[value],
}));

/** Şablon değerlerini form değerlerine çevirir (tarih ve durum şablonda yok) */
export const templateValues = (t: IssueTemplate): Partial<IssueFormValues> => ({
  title: t.title,
  description: t.description,
  typeId: t.typeId,
  priority: t.priority,
  assignee: t.assignee,
  watchers: t.watchers,
  locationDetail: t.locationDetail,
  rootCauseId: t.rootCauseId,
  custom: t.custom,
});

/** Formun başlangıç değerleri: düzenlenen Issue'dan ya da boş */
function emptyValues(issue: Issue | undefined): IssueFormValues {
  return {
    title: issue?.title ?? '',
    description: issue?.description ?? '',
    typeId: issue?.type.id ?? '',
    status: issue && issue.status !== 'draft' ? issue.status : 'open',
    priority: issue?.priority ?? null,
    assignee: issue?.assignee ?? null,
    watchers: issue?.watchers ?? [],
    startDate: issue?.startDate ?? null,
    dueDate: issue?.dueDate ?? null,
    locationId: issue?.location?.id ?? null,
    locationDetail: issue?.locationDetail ?? '',
    rootCauseId: issue?.rootCause?.id ?? null,
    custom: issue?.custom ?? {},
  };
}

/**
 * Yeni Issue ve düzenleme formu. Oluştururken "Save as draft" ve "Create" düğmeleri; şablon
 * seçilirse alanları doldurur. `mode="template"` şablon düzenleyicisidir (2.6b): şablon adı sorulur;
 * durum, tarihler ve zorunluluk yoktur.
 */
export function IssueForm({
  projectId,
  issue,
  mode = 'issue',
  initial,
  initialName = '',
  pending,
  error,
  onSubmit,
  onCancel,
  compact = false,
}: {
  projectId: string;
  /** Düzenlenen Issue; yoksa yeni */
  issue?: Issue;
  mode?: 'issue' | 'template';
  /** Başlangıç değerleri (şablon düzenleme/çoğaltma) */
  initial?: Partial<IssueFormValues> | undefined;
  initialName?: string;
  pending: boolean;
  error: unknown;
  onSubmit: (values: IssueFormValues, draft: boolean, templateName: string) => void;
  onCancel: () => void;
  /** Dar alan (inspector): alanlar tek sütun */
  compact?: boolean;
}) {
  const config = useIssueConfig(projectId);
  const principals = usePrincipalOptions(projectId);
  const locations = useLocations(projectId).query;
  const forTemplate = mode === 'template';
  const [name, setName] = useState(initialName);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [v, setV] = useState<IssueFormValues>({ ...emptyValues(issue), ...initial });
  const [invalid, setInvalid] = useState<string>();
  const set = <K extends keyof IssueFormValues>(k: K, value: IssueFormValues[K]) =>
    setV((old) => ({ ...old, [k]: value }));

  // Pasif ve (2.6b) kişiye görünmeyen tipler yeni kayıtta seçilemez; düzenlemede mevcut tip kalır.
  // Şablonu yalnızca yönetici düzenler: tüm tipleri görür.
  const visible = forTemplate ? null : (config.data?.visibleTypeIds ?? null);
  const typeOptions = (config.data?.categories ?? [])
    .map((c) => ({
      group: c.name,
      items: c.types
        .filter(
          (t) =>
            (t.active && c.active && (!visible || visible.includes(t.id))) ||
            t.id === issue?.type.id,
        )
        .map((t) => ({ value: t.id, label: t.name })),
    }))
    .filter((g) => g.items.length > 0);
  const templates = forTemplate || issue ? [] : (config.data?.templates ?? []);

  const type = config.data?.categories.flatMap((c) => c.types).find((t) => t.id === v.typeId);
  const fields = type?.fields ?? EMPTY_TYPE_FIELDS;
  const shown = (k: IssueStandardField) => !fields.hidden.includes(k);
  // Şablonda zorunluluk işaretlenmez (Forma)
  const req = (k: string) => !forTemplate && fields.required.includes(k);
  const customFields = (config.data?.customFields ?? []).filter(
    (f) => fields.custom.includes(f.id) && (f.active || v.custom[f.id] != null),
  );
  const statusOptions = (config.data?.activeStatuses ?? [])
    .filter((s) => s !== 'draft')
    .map((value) => ({ value, label: ISSUE_STATUS_LABELS[value] }));
  const rootCauseOptions = rootCauseChoices(config.data, issue?.rootCause?.id);

  const submit = (draft: boolean) => (e?: FormEvent) => {
    e?.preventDefault();
    if (forTemplate && !name.trim()) return setInvalid('Enter a template name');
    if (!forTemplate && !v.title.trim()) return setInvalid('Enter a title');
    if (!v.typeId) return setInvalid('Choose a type');
    // Yeni Issue yayımlanırken zorunlu alanlar (düzenlemede API denetler)
    if (!issue && !draft && !forTemplate) {
      const missing = missingRequiredFields(fields, formFieldValues(v), customFields);
      if (missing.length) return setInvalid(requiredFieldsMessage(missing));
    }
    setInvalid(undefined);
    onSubmit(v, draft, name.trim());
  };

  return (
    <form onSubmit={submit(false)} noValidate>
      <Stack>
        {forTemplate && (
          <TextInput
            label="Template name"
            withAsterisk
            data-autofocus
            value={name}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setName(value);
            }}
          />
        )}
        {templates.length > 0 && (
          <Select
            label="Template"
            aria-label="Template"
            data={templates.map((t) => ({ value: t.id, label: t.name }))}
            value={templateId}
            placeholder="No template"
            clearable
            onChange={(id) => {
              setTemplateId(id);
              const t = templates.find((x) => x.id === id);
              // Şablon alanları doldurur; tarih ve durum korunur
              if (t) setV((old) => ({ ...old, ...templateValues(t), title: t.title || old.title }));
            }}
          />
        )}
        <TextInput
          label="Title"
          withAsterisk={!forTemplate}
          data-autofocus={forTemplate ? undefined : true}
          value={v.title}
          onChange={(e) => {
            const value = e.currentTarget.value;
            set('title', value);
          }}
        />
        <SimpleGrid cols={compact ? 1 : { base: 1, sm: 2 }}>
          <Select
            label="Type"
            withAsterisk
            aria-label="Issue type"
            data={typeOptions}
            value={v.typeId || null}
            onChange={(t) => set('typeId', t ?? '')}
            searchable
            placeholder="Select"
          />
          {!issue && !forTemplate && (
            <Select
              label="Status"
              aria-label="Issue status"
              data={statusOptions}
              value={v.status}
              allowDeselect={false}
              onChange={(s) => s && set('status', s as IssueFormValues['status'])}
            />
          )}
          {shown('assignee') && (
            <Select
              withAsterisk={req('assignee')}
              label="Assigned to"
              aria-label="Assigned to"
              data={principals}
              value={v.assignee ? fromRef(v.assignee) : null}
              onChange={(a) => set('assignee', a ? toRef(a) : null)}
              searchable
              clearable
              placeholder="Unassigned"
            />
          )}
          {shown('watchers') && (
            <MultiSelect
              withAsterisk={req('watchers')}
              label="Watchers"
              aria-label="Watchers"
              data={principals}
              value={v.watchers.map(fromRef)}
              onChange={(w) => set('watchers', w.map(toRef))}
              searchable
            />
          )}
          {shown('priority') && (
            <Select
              withAsterisk={req('priority')}
              label="Priority"
              aria-label="Priority"
              data={PRIORITY_OPTIONS}
              value={v.priority}
              onChange={(p) => set('priority', (p as IssuePriority | null) ?? null)}
              clearable
              placeholder="None"
            />
          )}
          {shown('rootCause') && (
            <Select
              withAsterisk={req('rootCause')}
              label="Root cause"
              aria-label="Root cause"
              data={rootCauseOptions}
              value={v.rootCauseId}
              onChange={(r) => set('rootCauseId', r)}
              searchable
              clearable
              placeholder="None"
            />
          )}
          {shown('location') && !forTemplate && (
            <Select
              withAsterisk={req('location')}
              label="Location"
              aria-label="Location"
              data={locationOptions(locations.data?.items ?? [])}
              value={v.locationId}
              onChange={(l) => set('locationId', l)}
              searchable
              clearable
              placeholder={locations.data?.items.length ? 'None' : 'No locations in this project'}
            />
          )}
          {shown('locationDetail') && (
            <TextInput
              withAsterisk={req('locationDetail')}
              label="Location detail"
              value={v.locationDetail}
              onChange={(e) => {
                const value = e.currentTarget.value;
                set('locationDetail', value);
              }}
            />
          )}
          {shown('startDate') && !forTemplate && (
            <TextInput
              withAsterisk={req('startDate')}
              label="Start date"
              type="date"
              value={v.startDate ?? ''}
              onChange={(e) => {
                const value = e.currentTarget.value;
                set('startDate', value || null);
              }}
            />
          )}
          {shown('dueDate') && !forTemplate && (
            <TextInput
              withAsterisk={req('dueDate')}
              label="Due date"
              type="date"
              value={v.dueDate ?? ''}
              onChange={(e) => {
                const value = e.currentTarget.value;
                set('dueDate', value || null);
              }}
            />
          )}
          {customFields.map((f) => (
            <CustomFieldInput
              key={f.id}
              field={f}
              value={v.custom[f.id] ?? null}
              required={req(f.id)}
              onChange={(value) =>
                setV((old) => ({ ...old, custom: { ...old.custom, [f.id]: value } }))
              }
            />
          ))}
        </SimpleGrid>
        {shown('description') && (
          <Textarea
            withAsterisk={req('description')}
            label="Description"
            autosize
            minRows={3}
            value={v.description}
            onChange={(e) => {
              const value = e.currentTarget.value;
              set('description', value);
            }}
          />
        )}
        <ErrorAlert error={invalid ? new Error(invalid) : error} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onCancel}>
            Cancel
          </Button>
          {!issue && !forTemplate && (
            <Button variant="light" loading={pending} onClick={() => submit(true)()}>
              Save as draft
            </Button>
          )}
          <Button type="submit" loading={pending}>
            {issue || forTemplate ? 'Save' : 'Create'}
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
  cmp('locationId', issue.location?.id ?? null, v.locationId);
  cmp('locationDetail', issue.locationDetail ?? '', v.locationDetail.trim());
  cmp('rootCauseId', issue.rootCause?.id ?? null, v.rootCauseId);
  const custom: Record<string, CustomValue | null> = {};
  for (const [id, value] of Object.entries(v.custom))
    if (JSON.stringify(issue.custom[id] ?? null) !== JSON.stringify(value ?? null))
      custom[id] = value ?? null;
  if (Object.keys(custom).length) out.custom = custom;
  if ('description' in out) out.description = v.description.trim() || null;
  if ('locationDetail' in out) out.locationDetail = v.locationDetail.trim() || null;
  return out;
}

/** Yalnızca dolu özel alan değerleri (oluşturma isteği için) */
export const filledCustom = (custom: IssueFormValues['custom']) =>
  Object.fromEntries(
    Object.entries(custom).filter(
      (e): e is [string, CustomValue] =>
        e[1] !== null && !(Array.isArray(e[1]) && e[1].length === 0),
    ),
  );

/** Zorunluluk denetimi için formdaki değerler */
export function formFieldValues(v: IssueFormValues): IssueFieldValues {
  return {
    description: v.description.trim() || null,
    assignee: v.assignee,
    watchers: v.watchers,
    priority: v.priority,
    startDate: v.startDate,
    dueDate: v.dueDate,
    location: v.locationId,
    locationDetail: v.locationDetail.trim() || null,
    rootCause: v.rootCauseId,
    custom: v.custom,
  };
}

/** Kök neden seçenekleri: etkin olanlar; düzenlemede mevcut değer pasif olsa da kalır */
function rootCauseChoices(config: IssueConfig | undefined, current: string | undefined) {
  return (config?.rootCauses ?? [])
    .map((c) => ({
      group: c.name,
      items: c.causes
        .filter((x) => (x.active && c.active) || x.id === current)
        .map((x) => ({ value: x.id, label: x.name })),
    }))
    .filter((g) => g.items.length > 0);
}
