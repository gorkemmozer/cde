import { z } from 'zod';
import { folderNameSchema } from './projects.js';

/**
 * Issue ayarları (dilim 2.6a): durumların etkinliği, kök nedenler, özel alanlar ve tip başına alan
 * yönetimi (zorunlu / gizli / tipteki özel alanlar). Forma: Issue Statuses Settings, Issue Root
 * Causes, Manage Fields in Issue Types.
 */

// --- Durumlar ---

/** Kapatılamayan durumlar (Forma) */
export const ALWAYS_ACTIVE_STATUSES = ['draft', 'open', 'closed'] as const;

// --- Kök nedenler ---

/** Yeni projede kurulan kök neden kategorileri (İngilizce, ADR 0031 U6; Forma: Coordination, Design, Quality, Safety) */
export const DEFAULT_ROOT_CAUSES: readonly { category: string; causes: readonly string[] }[] = [
  {
    category: 'Coordination',
    causes: ['Clash between disciplines', 'Delayed information', 'Missed coordination meeting'],
  },
  { category: 'Design', causes: ['Design error', 'Missing detail', 'Design change'] },
  {
    category: 'Quality',
    causes: ['Workmanship error', 'Material defect', 'Insufficient inspection'],
  },
  {
    category: 'Safety',
    causes: ['Lack of training', 'Equipment defect', 'Procedure not followed'],
  },
];

const nameSchema = folderNameSchema.max(100);
export const configNameSchema = nameSchema;

export const rootCauseSchema = z.object({ id: z.uuid(), name: z.string(), active: z.boolean() });
export const rootCauseCategorySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  active: z.boolean(),
  causes: z.array(rootCauseSchema),
});
export type RootCauseCategory = z.infer<typeof rootCauseCategorySchema>;

export const updateConfigItemSchema = z
  .object({ name: nameSchema, active: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'No changes');

// --- Özel alanlar ---

export const CUSTOM_FIELD_KINDS = [
  'text',
  'paragraph',
  'number',
  'date',
  'list',
  'multilist',
] as const;
export const customFieldKindSchema = z.enum(CUSTOM_FIELD_KINDS);
export type CustomFieldKind = z.infer<typeof customFieldKindSchema>;
export const CUSTOM_FIELD_KIND_LABELS: Record<CustomFieldKind, string> = {
  text: 'Text',
  paragraph: 'Paragraph',
  number: 'Number',
  date: 'Date',
  list: 'Drop-down list',
  multilist: 'Multi-select list',
};
export const isListKind = (k: CustomFieldKind) => k === 'list' || k === 'multilist';

const optionSchema = z.string().trim().min(1, 'Option cannot be empty').max(64);
const optionsSchema = z
  .array(optionSchema)
  .max(400)
  .refine((o) => new Set(o).size === o.length, 'Options must be unique');

export const customFieldSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: customFieldKindSchema,
  options: z.array(z.string()),
  active: z.boolean(),
});
export type CustomField = z.infer<typeof customFieldSchema>;

export const createCustomFieldSchema = z
  .object({ name: nameSchema, kind: customFieldKindSchema, options: optionsSchema.default([]) })
  .refine((f) => !isListKind(f.kind) || f.options.length > 0, {
    message: 'A list field needs at least one option',
    path: ['options'],
  });
export type CreateCustomFieldInput = z.input<typeof createCustomFieldSchema>;
export const updateCustomFieldSchema = z
  .object({ name: nameSchema, options: optionsSchema, active: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'No changes');
export type UpdateCustomFieldInput = z.infer<typeof updateCustomFieldSchema>;

/** Özel alan değeri: metin/tarih/liste → string, sayı → number, çoklu liste → string[] */
export const customValueSchema = z.union([z.string(), z.number(), z.array(z.string())]);
export type CustomValue = z.infer<typeof customValueSchema>;
/** Girdi: alan kimliği → değer; null değeri siler */
export const customValuesInputSchema = z.record(z.uuid(), customValueSchema.nullable());

/** Değeri alanın türüne göre doğrular; geçersizse Türkçe hata iletisi döner */
export function validateCustomValue(field: CustomField, value: CustomValue): string | null {
  const bad = `Invalid value for the "${field.name}" field`;
  switch (field.kind) {
    case 'text':
      return typeof value === 'string' && value.length <= 255 ? null : bad;
    case 'paragraph':
      return typeof value === 'string' && value.length <= 10_000 ? null : bad;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? null : bad;
    case 'date':
      return typeof value === 'string' && z.iso.date().safeParse(value).success ? null : bad;
    case 'list':
      return typeof value === 'string' && field.options.includes(value) ? null : bad;
    case 'multilist':
      return Array.isArray(value) &&
        value.every((v) => field.options.includes(v)) &&
        new Set(value).size === value.length
        ? null
        : bad;
  }
}

/** Boş sayılan değer (zorunluluk denetimi için) */
export const isEmptyValue = (v: unknown) =>
  v === null ||
  v === undefined ||
  (typeof v === 'string' && v.trim() === '') ||
  (Array.isArray(v) && v.length === 0);

// --- Tip başına alanlar ---

/** Yönetilebilen standart alanlar (başlık, tip, durum her zaman zorunlu ve görünür) */
export const ISSUE_STANDARD_FIELDS = [
  'description',
  'assignee',
  'watchers',
  'priority',
  'startDate',
  'dueDate',
  'location',
  'locationDetail',
  'rootCause',
] as const;
export const issueStandardFieldSchema = z.enum(ISSUE_STANDARD_FIELDS);
export type IssueStandardField = z.infer<typeof issueStandardFieldSchema>;
export const ISSUE_FIELD_LABELS: Record<IssueStandardField, string> = {
  description: 'Description',
  assignee: 'Assigned to',
  watchers: 'Watchers',
  priority: 'Priority',
  startDate: 'Start date',
  dueDate: 'Due date',
  location: 'Location',
  locationDetail: 'Location detail',
  rootCause: 'Root cause',
};

/**
 * Tipin alan ayarı. `required`: standart alan adı ya da tipteki özel alanın kimliği. Gizli alan
 * zorunlu olamaz; gizlenen alanın verisi silinmez.
 */
export const issueTypeFieldsSchema = z
  .object({
    required: z.array(z.string()).max(100).default([]),
    hidden: z.array(issueStandardFieldSchema).default([]),
    custom: z.array(z.uuid()).max(100).default([]),
  })
  .refine((f) => f.required.every((k) => !f.hidden.includes(k as IssueStandardField)), {
    message: 'A hidden field cannot be required',
  })
  .refine(
    (f) =>
      f.required.every(
        (k) => (ISSUE_STANDARD_FIELDS as readonly string[]).includes(k) || f.custom.includes(k),
      ),
    { message: 'A required field is not in the type' },
  );
export type IssueTypeFields = z.infer<typeof issueTypeFieldsSchema>;
export const EMPTY_TYPE_FIELDS: IssueTypeFields = { required: [], hidden: [], custom: [] };

/** Zorunluluk denetimi için Issue'nun alan değerleri */
export interface IssueFieldValues {
  description: string | null;
  assignee: unknown;
  watchers: unknown[];
  priority: string | null;
  startDate: string | null;
  dueDate: string | null;
  /** Konum kimliği (2.11c) */
  location: string | null;
  locationDetail: string | null;
  rootCause: string | null;
  custom: Record<string, unknown>;
}

/** Eksik zorunlu alanların görünen adları (boşsa tamam) */
export function missingRequiredFields(
  fields: IssueTypeFields,
  values: IssueFieldValues,
  customFields: readonly Pick<CustomField, 'id' | 'name'>[],
): string[] {
  const out: string[] = [];
  for (const key of fields.required) {
    if ((ISSUE_STANDARD_FIELDS as readonly string[]).includes(key)) {
      const k = key as IssueStandardField;
      if (isEmptyValue(values[k])) out.push(ISSUE_FIELD_LABELS[k]);
    } else if (isEmptyValue(values.custom[key])) {
      out.push(customFields.find((f) => f.id === key)?.name ?? 'Custom field');
    }
  }
  return out;
}

export const requiredFieldsMessage = (missing: string[]) =>
  `Required fields are missing: ${missing.join(', ')}. You can save the issue as a draft.`;
