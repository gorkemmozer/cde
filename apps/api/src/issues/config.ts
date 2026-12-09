// Issue ayarları (dilim 2.6a): etkin durumlar, kök nedenler, özel alanlar ve tip başına alan ayarı.
import {
  ACTIVE_ISSUE_STATUSES,
  customFieldKindSchema,
  DEFAULT_ROOT_CAUSES,
  EMPTY_TYPE_FIELDS,
  issueStatusSchema,
  issueTypeFieldsSchema,
  searchKey,
  sortByName,
  validateCustomValue,
  type CustomField,
  type CustomValue,
  issueTemplateFieldsSchema,
  type IssueConfig,
  type IssueTemplate,
  type IssueStatus,
  type IssueTypeFields,
} from '@cde/shared';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '@cde/db';
import { HttpError } from '../http/errors.js';
import { ensureIssueTypes, type IssueAccess } from './service.js';

type Db = PrismaClient | Prisma.TransactionClient;
const badRequest = (code: string, message: string) => new HttpError(400, code, message);

/** Saklanan alan ayarı; bozuk/boş JSON boş ayar sayılır */
export function typeFields(json: unknown): IssueTypeFields {
  const parsed = issueTypeFieldsSchema.safeParse(json ?? {});
  return parsed.success ? parsed.data : EMPTY_TYPE_FIELDS;
}

const customValuesSchema = z.record(z.string(), z.unknown());
/** Saklanan özel alan değerleri */
export const customValues = (json: unknown) =>
  (customValuesSchema.safeParse(json).data ?? {}) as Record<string, CustomValue>;

/**
 * Varsayılan tipleri ve ilk erişimde kök nedenleri kurar (yönetici hepsini silse de yeniden
 * kurulmaz: `rootCausesSeeded`). Eşzamanlı istekler proje başına kilitle sıraya girer.
 */
export async function ensureIssueConfig(db: PrismaClient, projectId: string) {
  await ensureIssueTypes(db, projectId);
  const seeded = await db.issueSettings.findUnique({ where: { projectId } });
  if (seeded?.rootCausesSeeded) return;
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`issue-config:${projectId}`}))`;
    const s = await tx.issueSettings.findUnique({ where: { projectId } });
    if (s?.rootCausesSeeded) return;
    for (const { category, causes } of DEFAULT_ROOT_CAUSES)
      await tx.issueRootCauseCategory.create({
        data: {
          projectId,
          name: category,
          nameSearch: searchKey(category),
          causes: { create: causes.map((name) => ({ name, nameSearch: searchKey(name) })) },
        },
      });
    await tx.issueSettings.upsert({
      where: { projectId },
      create: { projectId, activeStatuses: [...ACTIVE_ISSUE_STATUSES], rootCausesSeeded: true },
      update: { rootCausesSeeded: true },
    });
  });
}

/** Projede etkin durumlar (ayar yoksa varsayılan) */
export async function activeStatuses(db: Db, projectId: string): Promise<IssueStatus[]> {
  const s = await db.issueSettings.findUnique({ where: { projectId } });
  const parsed = z.array(issueStatusSchema).safeParse(s?.activeStatuses);
  return parsed.success && parsed.data.length ? parsed.data : [...ACTIVE_ISSUE_STATUSES];
}

const toCustomField = (f: {
  id: string;
  name: string;
  kind: string;
  options: string[];
  active: boolean;
}): CustomField => ({
  id: f.id,
  name: f.name,
  kind: customFieldKindSchema.parse(f.kind),
  options: f.options,
  active: f.active,
});

export async function loadCustomFields(db: Db, projectId: string) {
  const rows = await db.issueCustomField.findMany({ where: { projectId } });
  return sortByName(rows).map(toCustomField);
}

const templateDataSchema = issueTemplateFieldsSchema.omit({ typeId: true }).partial();

/** Saklanan şablonun API biçimi; eksik/bozuk alanlar boş sayılır */
export function toTemplate(row: {
  id: string;
  name: string;
  active: boolean;
  typeId: string;
  data: unknown;
}): IssueTemplate {
  const d = templateDataSchema.safeParse(row.data).data ?? {};
  return {
    id: row.id,
    name: row.name,
    active: row.active,
    typeId: row.typeId,
    title: d.title ?? '',
    description: d.description ?? '',
    priority: d.priority ?? null,
    assignee: d.assignee ?? null,
    watchers: d.watchers ?? [],
    locationDetail: d.locationDetail ?? '',
    rootCauseId: d.rootCauseId ?? null,
    custom: d.custom ?? {},
  };
}

/**
 * Tek seferde proje yapılandırması (form ve ayarlar sayfası). `access` verilmezse (yönetici
 * ayarları) tüm şablonlar ve tipler; verilirse kişinin görünen tipleri ve kullanabileceği şablonlar.
 */
export async function loadIssueConfig(
  db: PrismaClient,
  projectId: string,
  access?: IssueAccess,
): Promise<IssueConfig> {
  await ensureIssueConfig(db, projectId);
  const [cats, statuses, causeCats, customFields, templates] = await Promise.all([
    db.issueCategory.findMany({ where: { projectId }, include: { types: true } }),
    activeStatuses(db, projectId),
    db.issueRootCauseCategory.findMany({ where: { projectId }, include: { causes: true } }),
    loadCustomFields(db, projectId),
    db.issueTemplate.findMany({
      where: { projectId },
      include: { type: { include: { category: { select: { active: true } } } } },
    }),
  ]);
  const admin = !access || access.level === 'admin';
  const visible = access?.visibleTypes ?? null;
  return {
    visibleTypeIds: visible && [...visible],
    templates: sortByName(templates)
      .filter(
        (t) =>
          admin ||
          (t.active &&
            t.type.active &&
            t.type.category.active &&
            (!visible || visible.has(t.typeId))),
      )
      .map(toTemplate),
    // Yönetici olmayana yalnızca görebildiği tipler (ADR 0016; 2.12 bulgu 8)
    categories: sortByName(
      cats
        .map((c) => ({
          ...c,
          types: c.types.filter((t) => admin || !visible || visible.has(t.id)),
        }))
        .filter((c) => admin || !visible || c.types.length > 0),
    ).map((c) => ({
      id: c.id,
      name: c.name,
      active: c.active,
      types: sortByName(c.types).map((t) => ({
        id: t.id,
        categoryId: c.id,
        name: t.name,
        active: t.active,
        fields: typeFields(t.fields),
      })),
    })),
    activeStatuses: statuses,
    rootCauses: sortByName(causeCats).map((c) => ({
      id: c.id,
      name: c.name,
      active: c.active,
      causes: sortByName(c.causes).map((x) => ({ id: x.id, name: x.name, active: x.active })),
    })),
    customFields,
  };
}

/** Yeni seçilen kök neden: bu projede ve etkin olmalı; adı (etkinlik kaydı için) döner */
export async function assertRootCause(db: Db, projectId: string, id: string) {
  const cause = await db.issueRootCause.findUnique({
    where: { id },
    include: { category: true },
  });
  if (!cause || cause.category.projectId !== projectId)
    throw badRequest('invalid_root_cause', 'Root cause not found');
  if (!cause.active || !cause.category.active)
    throw badRequest('inactive_root_cause', 'This root cause is inactive');
  return cause.name;
}

/**
 * Özel alan girdisini mevcut değerlerle birleştirir. Verilen her alan tipte ve etkin olmalı, değer
 * türüne uymalı; null değeri siler. Tipte olmayan eski değerler korunur (tip değişince veri kaybolmaz).
 */
export function mergeCustomValues(
  current: Record<string, CustomValue>,
  input: Record<string, CustomValue | null>,
  fields: Pick<IssueTypeFields, 'custom'>,
  customFields: readonly CustomField[],
) {
  const out = new Map(Object.entries(current));
  const changes: { id: string; name: string; from: CustomValue | null; to: CustomValue | null }[] =
    [];
  for (const [id, value] of Object.entries(input)) {
    const field = customFields.find((f) => f.id === id);
    if (!field || !fields.custom.includes(id))
      throw badRequest('invalid_field', 'The custom field is not used by this type');
    const before = current[id] ?? null;
    if (value === null) out.delete(id);
    else {
      if (!field.active)
        throw badRequest('inactive_field', `The "${field.name}" field is inactive`);
      const err = validateCustomValue(field, value);
      if (err) throw badRequest('invalid_field', err);
      out.set(id, value);
    }
    const after = out.get(id) ?? null;
    if (JSON.stringify(before) !== JSON.stringify(after))
      changes.push({ id, name: field.name, from: before, to: after });
  }
  return { values: Object.fromEntries(out), changes };
}
