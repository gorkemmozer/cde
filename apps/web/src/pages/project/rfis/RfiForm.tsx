import {
  RFI_IMPACT_LABELS,
  RFI_IMPACTS,
  RFI_LIMITS,
  RFI_PRIORITIES,
  RFI_PRIORITY_LABELS,
  RFI_WORKFLOW_LABELS,
  type CustomField,
  type CustomValue,
  type PrincipalRef,
  type Rfi,
  type RfiStandardField,
  type RfiType,
  type UpdateRfiInput,
} from '@cde/shared';
import {
  Button,
  Group,
  MultiSelect,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { useState } from 'react';
import { useLocations, useMembers } from '../../../api/hooks.js';
import { locationOptions } from '../Locations.js';
import { CustomFieldInput } from '../issues/fields.js';
import { fromRef, toRef, usePrincipalOptions } from '../issues/principals.js';

type Watcher = Exclude<PrincipalRef, { principalType: 'all' }>;

export interface RfiFormValues {
  typeId: string | null;
  title: string;
  question: string;
  suggestedAnswer: string;
  managerId: string | null;
  coordinatorId: string | null;
  reviewers: string[];
  optionalReviewers: string[];
  watchers: Watcher[];
  dueDate: string | null;
  locationId: string | null;
  locationDetail: string;
  costImpact: (typeof RFI_IMPACTS)[number] | null;
  scheduleImpact: (typeof RFI_IMPACTS)[number] | null;
  priority: (typeof RFI_PRIORITIES)[number] | null;
  discipline: string;
  category: string;
  externalId: string;
  /** Özel alan değerleri (alan kimliği → değer) */
  custom: Record<string, CustomValue>;
}

const addDays = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Tipin varsayılanlarıyla boş form; tip değişince kişiler ve termin yeniden dolar */
export function valuesForType(type: RfiType | null, prev?: RfiFormValues): RfiFormValues {
  const d = type?.defaults;
  return {
    typeId: type?.id ?? null,
    title: prev?.title ?? '',
    question: prev?.question ?? '',
    suggestedAnswer: prev?.suggestedAnswer ?? '',
    managerId: d?.managerId ?? null,
    coordinatorId: type?.workflow === 'coordinator' ? (d?.coordinatorId ?? null) : null,
    reviewers: d?.reviewers ?? [],
    optionalReviewers: d?.optionalReviewers ?? [],
    watchers: (d?.watchers ?? []) as Watcher[],
    dueDate: d?.dueDays != null ? addDays(d.dueDays) : (prev?.dueDate ?? null),
    locationId: prev?.locationId ?? null,
    locationDetail: prev?.locationDetail ?? '',
    costImpact: prev?.costImpact ?? null,
    scheduleImpact: prev?.scheduleImpact ?? null,
    priority: prev?.priority ?? null,
    discipline: prev?.discipline ?? '',
    category: prev?.category ?? '',
    externalId: prev?.externalId ?? '',
    custom: prev?.custom ?? {},
  };
}

export function valuesFromRfi(rfi: Rfi): RfiFormValues {
  return {
    typeId: rfi.type.id,
    title: rfi.title,
    question: rfi.question,
    suggestedAnswer: rfi.suggestedAnswer ?? '',
    managerId: rfi.manager?.principalId ?? null,
    coordinatorId: rfi.coordinator?.principalId ?? null,
    reviewers: rfi.reviewers.map((r) => r.principalId),
    optionalReviewers: rfi.optionalReviewers.map((r) => r.principalId),
    watchers: rfi.watchers.map((w) => ({
      principalType: w.principalType,
      principalId: w.principalId,
    })),
    dueDate: rfi.dueDate,
    locationId: rfi.location?.id ?? null,
    locationDetail: rfi.locationDetail ?? '',
    costImpact: rfi.costImpact,
    scheduleImpact: rfi.scheduleImpact,
    priority: rfi.priority,
    discipline: rfi.discipline ?? '',
    category: rfi.category ?? '',
    externalId: rfi.externalId ?? '',
    custom: rfi.custom,
  };
}

const orNull = (s: string) => (s.trim() ? s.trim() : null);

/** API gövdesi (tümü; özel alanlarda yalnızca dolu olanlar) */
export function toRfiInput(v: RfiFormValues) {
  return {
    custom: v.custom as Record<string, CustomValue | null>,
    title: v.title.trim(),
    question: v.question.trim(),
    suggestedAnswer: orNull(v.suggestedAnswer),
    managerId: v.managerId,
    coordinatorId: v.coordinatorId,
    reviewers: v.reviewers,
    optionalReviewers: v.optionalReviewers,
    watchers: v.watchers,
    dueDate: v.dueDate,
    locationId: v.locationId,
    locationDetail: orNull(v.locationDetail),
    costImpact: v.costImpact,
    scheduleImpact: v.scheduleImpact,
    priority: v.priority,
    discipline: orNull(v.discipline),
    category: orNull(v.category),
    externalId: orNull(v.externalId),
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (a: readonly string[]) => [...a].sort();
const watcherKeys = (w: readonly Watcher[]) => sorted(w.map(fromRef));

/** Düzenlemede yalnızca değişen alanlar gönderilir (etkinlikte doğru alanlar görünür) */
export function changedRfiFields(rfi: Rfi, v: RfiFormValues): UpdateRfiInput & { typeId?: string } {
  const before = toRfiInput(valuesFromRfi(rfi));
  const after = toRfiInput(v);
  const out: Record<string, unknown> = {};
  // Özel alanlar: yalnızca değişen anahtarlar; silinen null
  const custom: Record<string, CustomValue | null> = {};
  for (const id of new Set([...Object.keys(rfi.custom), ...Object.keys(v.custom)])) {
    const a = rfi.custom[id] ?? null;
    const b = v.custom[id] ?? null;
    if (!same(a, b)) custom[id] = b;
  }
  if (Object.keys(custom).length) out.custom = custom;
  for (const key of Object.keys(after) as (keyof typeof after)[]) {
    if (key === 'custom') continue;
    const a = before[key];
    const b = after[key];
    const equal =
      key === 'watchers'
        ? same(watcherKeys(a as Watcher[]), watcherKeys(b as Watcher[]))
        : key === 'reviewers' || key === 'optionalReviewers'
          ? same(sorted(a as string[]), sorted(b as string[]))
          : same(a, b);
    if (!equal) out[key] = b;
  }
  if (v.typeId && v.typeId !== rfi.type.id) out.typeId = v.typeId;
  return out as UpdateRfiInput & { typeId?: string };
}

/**
 * RFI formu (dilim 3.1b): oluşturmada tip seçilince tipin varsayılan kişileri ve termini dolar;
 * düzenlemede tip yalnızca taslakta değişir. Kişi alanları yalnızca proje üyeleri (izleyici
 * rol/şirket de olabilir). Uygunluğu (seviye) API denetler.
 */
export function RfiForm({
  projectId,
  types,
  customFields,
  initial,
  typeEditable,
  submitting,
  onCancel,
  actions,
  compact = false,
}: {
  projectId: string;
  types: RfiType[];
  customFields: CustomField[];
  initial: RfiFormValues;
  typeEditable: boolean;
  submitting: boolean;
  onCancel: () => void;
  /** Gönderim düğmeleri: değerlerle çağrılır */
  actions: { label: string; variant?: string; onClick: (v: RfiFormValues) => void }[];
  /** Dar alan (inspector): alanlar tek sütun */
  compact?: boolean;
}) {
  const [v, setV] = useState<RfiFormValues>(initial);
  const set = <K extends keyof RfiFormValues>(key: K, value: RfiFormValues[K]) =>
    setV((p) => ({ ...p, [key]: value }));
  const members = useMembers(projectId);
  const locations = useLocations(projectId).query;
  const principals = usePrincipalOptions(projectId);
  const people = (members.data ?? []).map((m) => ({
    value: m.userId,
    label: m.name ?? m.username,
  }));
  const type = types.find((t) => t.id === v.typeId) ?? null;
  const coordinatorFlow = type?.workflow === 'coordinator';
  const required = new Set(type?.fields.required ?? []);
  const req = (f: RfiStandardField) => required.has(f);
  // Tipteki özel alanlar; pasif alan yalnızca değeri varsa (veri kaybolmasın) gösterilir
  const typeCustom = (type?.fields.custom ?? [])
    .map((id) => customFields.find((f) => f.id === id))
    .filter((f): f is CustomField => !!f && (f.active || v.custom[f.id] !== undefined));
  const valid = v.title.trim() !== '' && v.question.trim() !== '';
  const impact = RFI_IMPACTS.map((i) => ({ value: i, label: RFI_IMPACT_LABELS[i] }));

  return (
    <Stack>
      {typeEditable && (
        <Select
          label="Type"
          aria-label="RFI type"
          data={types.map((t) => ({ value: t.id, label: t.name }))}
          value={v.typeId}
          allowDeselect={false}
          onChange={(id) => {
            const t = types.find((x) => x.id === id) ?? null;
            setV((p) => valuesForType(t, p));
          }}
        />
      )}
      {type && (
        <Text size="xs" c="dimmed">
          {RFI_WORKFLOW_LABELS[type.workflow]}
        </Text>
      )}
      <TextInput
        label="Title"
        withAsterisk
        maxLength={RFI_LIMITS.title}
        value={v.title}
        onChange={(e) => {
          const value = e.currentTarget.value;
          set('title', value);
        }}
      />
      <Textarea
        label="Question"
        withAsterisk
        autosize
        minRows={3}
        maxLength={RFI_LIMITS.question}
        value={v.question}
        onChange={(e) => {
          const value = e.currentTarget.value;
          set('question', value);
        }}
      />
      <Textarea
        label="Suggested answer"
        withAsterisk={req('suggestedAnswer')}
        autosize
        minRows={2}
        maxLength={RFI_LIMITS.question}
        value={v.suggestedAnswer}
        onChange={(e) => {
          const value = e.currentTarget.value;
          set('suggestedAnswer', value);
        }}
      />
      <SimpleGrid cols={compact ? 1 : { base: 1, sm: 2 }}>
        <Select
          label="RFI manager"
          aria-label="RFI manager"
          data={people}
          value={v.managerId}
          onChange={(id) => set('managerId', id)}
          searchable
          clearable
          placeholder="Required to submit"
        />
        {coordinatorFlow && (
          <Select
            label="Coordinator"
            aria-label="Coordinator"
            data={people}
            value={v.coordinatorId}
            onChange={(id) => set('coordinatorId', id)}
            searchable
            clearable
          />
        )}
        <MultiSelect
          label="Reviewers"
          withAsterisk={req('reviewers')}
          aria-label="Reviewers"
          data={people}
          value={v.reviewers}
          onChange={(ids) => set('reviewers', ids)}
          maxValues={RFI_LIMITS.reviewers}
          searchable
        />
        <MultiSelect
          label="Optional reviewers"
          aria-label="Optional reviewers"
          data={people}
          value={v.optionalReviewers}
          onChange={(ids) => set('optionalReviewers', ids)}
          searchable
        />
        <MultiSelect
          label="Watchers"
          withAsterisk={req('watchers')}
          aria-label="Watchers"
          data={principals}
          value={v.watchers.map(fromRef)}
          onChange={(vals) => set('watchers', vals.map(toRef) as Watcher[])}
          searchable
        />
        <TextInput
          label="Due date"
          withAsterisk={req('dueDate')}
          type="date"
          value={v.dueDate ?? ''}
          onChange={(e) => {
            const value = e.currentTarget.value;
            set('dueDate', value || null);
          }}
        />
        <Select
          label="Location"
          withAsterisk={req('location')}
          aria-label="Location"
          data={locationOptions(locations.data?.items ?? [])}
          value={v.locationId}
          onChange={(l) => set('locationId', l)}
          searchable
          clearable
          placeholder={locations.data?.items.length ? 'None' : 'No locations in this project'}
        />
        <TextInput
          label="Location detail"
          withAsterisk={req('locationDetail')}
          value={v.locationDetail}
          onChange={(e) => {
            const value = e.currentTarget.value;
            set('locationDetail', value);
          }}
        />
        <Select
          label="Priority"
          withAsterisk={req('priority')}
          aria-label="Priority"
          data={RFI_PRIORITIES.map((p) => ({ value: p, label: RFI_PRIORITY_LABELS[p] }))}
          value={v.priority}
          onChange={(p) => set('priority', p as RfiFormValues['priority'])}
          clearable
        />
        <Select
          label="Cost impact"
          withAsterisk={req('costImpact')}
          aria-label="Cost impact"
          data={impact}
          value={v.costImpact}
          onChange={(p) => set('costImpact', p as RfiFormValues['costImpact'])}
          clearable
        />
        <Select
          label="Schedule impact"
          withAsterisk={req('scheduleImpact')}
          aria-label="Schedule impact"
          data={impact}
          value={v.scheduleImpact}
          onChange={(p) => set('scheduleImpact', p as RfiFormValues['scheduleImpact'])}
          clearable
        />
        <TextInput
          label="Discipline"
          withAsterisk={req('discipline')}
          maxLength={100}
          value={v.discipline}
          onChange={(e) => {
            const value = e.currentTarget.value;
            set('discipline', value);
          }}
        />
        <TextInput
          label="Category"
          withAsterisk={req('category')}
          maxLength={100}
          value={v.category}
          onChange={(e) => {
            const value = e.currentTarget.value;
            set('category', value);
          }}
        />
        <TextInput
          label="External ID"
          withAsterisk={req('externalId')}
          maxLength={100}
          value={v.externalId}
          onChange={(e) => {
            const value = e.currentTarget.value;
            set('externalId', value);
          }}
        />
        {typeCustom.map((f) => (
          <CustomFieldInput
            key={f.id}
            field={f}
            value={v.custom[f.id] ?? null}
            required={required.has(f.id)}
            onChange={(value) =>
              setV((p) => ({
                ...p,
                custom: Object.fromEntries(
                  [...Object.entries(p.custom).filter(([k]) => k !== f.id)].concat(
                    value === null ? [] : [[f.id, value]],
                  ),
                ),
              }))
            }
          />
        ))}
      </SimpleGrid>
      {required.size > 0 && (
        <Text size="xs" c="dimmed">
          * Required to submit; a draft can be saved with missing fields.
        </Text>
      )}
      <Group justify="flex-end">
        <Button variant="default" onClick={onCancel}>
          Cancel
        </Button>
        {actions.map((a) => (
          <Button
            key={a.label}
            variant={a.variant ?? 'filled'}
            disabled={!valid}
            loading={submitting}
            onClick={() => a.onClick(v)}
          >
            {a.label}
          </Button>
        ))}
      </Group>
    </Stack>
  );
}
