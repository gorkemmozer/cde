// RFI tip alanları (dilim 3.1e): tipteki özel alanlar ve zorunlu alanlar. Zorunluluk gönderimde
// (taslaktan çıkış) hepsi; gönderilmiş RFI düzenlenirken yalnızca yeni eksik olanlar (Issue ile aynı).
import {
  customFieldSchema,
  EMPTY_RFI_TYPE_FIELDS,
  missingRfiFields,
  rfiRequiredMessage,
  rfiTypeFieldsSchema,
  sortByName,
  type CustomField,
  type CustomValue,
  type RfiFieldValues,
  type RfiTypeFields,
} from '@cde/shared';
import type { Prisma, PrismaClient } from '@cde/db';
import { HttpError } from '../http/errors.js';
import { rfiState, type RfiRow } from './service.js';

type Db = PrismaClient | Prisma.TransactionClient;

export const typeFields = (v: unknown): RfiTypeFields => {
  const parsed = rfiTypeFieldsSchema.safeParse(v);
  return parsed.success ? parsed.data : EMPTY_RFI_TYPE_FIELDS;
};

export async function loadRfiCustomFields(db: Db, projectId: string): Promise<CustomField[]> {
  const rows = await db.rfiCustomField.findMany({ where: { projectId } });
  return sortByName(rows).map((f) => customFieldSchema.parse(f));
}

export const customValues = (v: unknown): Record<string, CustomValue> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, CustomValue>) : {};

/** Satırdan zorunluluk denetimi değerleri */
export function rfiFieldValues(row: RfiRow): RfiFieldValues {
  const rfi = row.rfi;
  if (!rfi) throw new Error(`RFI fields missing: ${row.id}`);
  const s = rfiState(row);
  return {
    suggestedAnswer: rfi.suggestedAnswer,
    reviewers: s.reviewers,
    watchers: s.watchers,
    dueDate: rfi.dueDate,
    location: rfi.locationId,
    locationDetail: rfi.locationDetail,
    priority: rfi.priority,
    costImpact: rfi.costImpact,
    scheduleImpact: rfi.scheduleImpact,
    discipline: rfi.discipline,
    category: rfi.category,
    externalId: rfi.externalId,
    custom: customValues(rfi.custom),
  };
}

/** Eksik zorunlu alanlar; `before` verilirse yalnızca yeni eksik olanlar */
export function missingFor(
  row: RfiRow,
  customFields: readonly CustomField[],
  before?: RfiRow,
): string[] {
  const fields = typeFields(row.rfi?.type.fields);
  const after = missingRfiFields(fields, rfiFieldValues(row), customFields);
  if (!before) return after;
  const was = new Set(missingRfiFields(fields, rfiFieldValues(before), customFields));
  return after.filter((m) => !was.has(m));
}

export function assertNoMissing(missing: string[]) {
  if (missing.length) throw new HttpError(400, 'required_fields', rfiRequiredMessage(missing));
}
