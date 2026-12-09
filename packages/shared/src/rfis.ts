// RFI (bilgi talebi) kuralları – ADR 0030, dilim 3.1a. Forma'nın iki iş akışı (varsayılan ve
// koordinatörlü), "ball in court", görünürlük. API ve web aynı kuralları kullanır.
import { z } from 'zod';
import { attachmentSchema } from './attachments.js';
import {
  customFieldSchema,
  customValueSchema,
  customValuesInputSchema,
  isEmptyValue,
  type CustomField,
} from './issue-config.js';
import { appliesTo, type PrincipalType, type Subject } from './permissions.js';

export const RFI_LEVELS = [
  'none',
  'creator',
  'reviewer',
  'coordinator',
  'manager',
  'admin',
] as const;
export const rfiLevelSchema = z.enum(RFI_LEVELS);
export type RfiLevel = z.infer<typeof rfiLevelSchema>;
export const RFI_LEVEL_LABELS: Record<RfiLevel, string> = {
  none: 'No access',
  creator: 'Creator',
  reviewer: 'Reviewer',
  coordinator: 'Coordinator',
  manager: 'RFI manager',
  admin: 'Admin',
};
const rank = (l: RfiLevel) => RFI_LEVELS.indexOf(l);
export const rfiAtLeast = (actual: RfiLevel, required: RfiLevel) => rank(actual) >= rank(required);

export const RFI_STATUSES = [
  'draft',
  'submitted',
  'in_review',
  'answered',
  'closed',
  'void',
] as const;
export const rfiStatusSchema = z.enum(RFI_STATUSES);
export type RfiStatus = z.infer<typeof rfiStatusSchema>;
export const RFI_STATUS_LABELS: Record<RfiStatus, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  in_review: 'In review',
  answered: 'Answered',
  closed: 'Closed',
  void: 'Void',
};
export const RFI_STATUS_COLORS: Record<RfiStatus, string> = {
  draft: 'gray',
  submitted: 'yellow',
  in_review: 'blue',
  answered: 'teal',
  closed: 'green',
  void: 'dark',
};
/** Açık sayılan durumlar (görünürlük ayarı ve isteğe bağlı inceleyen yanıtı için) */
export const RFI_OPEN_STATUSES: readonly RfiStatus[] = ['submitted', 'in_review', 'answered'];

export const RFI_WORKFLOWS = ['default', 'coordinator'] as const;
export const rfiWorkflowSchema = z.enum(RFI_WORKFLOWS);
export type RfiWorkflow = z.infer<typeof rfiWorkflowSchema>;
export const RFI_WORKFLOW_LABELS: Record<RfiWorkflow, string> = {
  default: 'Standard workflow',
  coordinator: 'Workflow with coordinator',
};

/** İncelemede/cevaplandı durumunun sahibi (koordinatörlü akışta ayrışır) */
export const RFI_HOLDERS = ['manager', 'coordinator', 'reviewers'] as const;
export const rfiHolderSchema = z.enum(RFI_HOLDERS);
export type RfiHolder = z.infer<typeof rfiHolderSchema>;

export const RFI_IMPACTS = ['yes', 'no', 'unknown'] as const;
export const RFI_IMPACT_LABELS = { yes: 'Yes', no: 'No', unknown: 'Unknown' } as const;
export const RFI_PRIORITIES = ['high', 'normal', 'low'] as const;
export const RFI_PRIORITY_LABELS = { high: 'High', normal: 'Normal', low: 'Low' } as const;

export const RFI_LIMITS = {
  reviewers: 10,
  title: 300,
  question: 10_000,
  response: 10_000,
} as const;

export type RfiRole = 'creator' | 'manager' | 'coordinator' | 'reviewer' | 'optional_reviewer';

/** Kural hesabı için RFI durumu (kayıt + RFI satırından) */
export interface RfiState {
  status: RfiStatus;
  holder: RfiHolder | null;
  workflow: RfiWorkflow;
  createdById: string;
  managerId: string | null;
  coordinatorId: string | null;
  /** Zorunlu inceleyenler (kişi) */
  reviewers: readonly string[];
  optionalReviewers: readonly string[];
  /** Yanıt vermiş kişiler */
  responded: readonly string[];
  /** Yöneticinin atladığı zorunlu inceleyenler */
  skipped: readonly string[];
  watchers: readonly { principalType: Exclude<PrincipalType, 'all'>; principalId: string }[];
  /** Kapanıştan önceki durum ve sahibi (yeniden açma) */
  reopenTo: { status: RfiStatus; holder: RfiHolder | null } | null;
  deleted: boolean;
}

export interface RfiSettings {
  reopenClosed: boolean;
  closedVisibleToAll: boolean;
  openVisibleToReviewers: boolean;
  editOfficialResponse: boolean;
}
export const DEFAULT_RFI_SETTINGS: RfiSettings = {
  reopenClosed: false,
  closedVisibleToAll: true,
  openVisibleToReviewers: true,
  editOfficialResponse: false,
};

/** Kişinin bu RFI'daki rolleri (proje yöneticisi ve RFI yöneticisi seviyesi her yerde yönetici) */
export function rfiRoles(s: RfiState, subject: Subject, level: RfiLevel): Set<RfiRole> {
  const roles = new Set<RfiRole>();
  if (s.createdById === subject.userId) roles.add('creator');
  if (s.managerId === subject.userId || rfiAtLeast(level, 'manager')) roles.add('manager');
  if (s.coordinatorId === subject.userId) roles.add('coordinator');
  if (s.reviewers.includes(subject.userId)) roles.add('reviewer');
  if (s.optionalReviewers.includes(subject.userId)) roles.add('optional_reviewer');
  return roles;
}

/** Yanıtlaması beklenen (yanıt vermemiş, atlanmamış) zorunlu inceleyenler */
export const pendingReviewers = (s: RfiState) =>
  s.reviewers.filter((r) => !s.responded.includes(r) && !s.skipped.includes(r));

export interface BallInCourt {
  principalType: Exclude<PrincipalType, 'all'>;
  principalId: string;
}

/** Topun kimde olduğu (ADR 0030 §4); kapalı ve geçersizde boş ya da oluşturan */
export function ballInCourt(s: RfiState): BallInCourt[] {
  const member = (id: string | null): BallInCourt[] =>
    id ? [{ principalType: 'member', principalId: id }] : [];
  switch (s.status) {
    case 'draft':
    case 'closed':
      return member(s.createdById);
    case 'submitted':
      return member(s.managerId);
    case 'in_review':
      return s.holder === 'coordinator'
        ? member(s.coordinatorId)
        : pendingReviewers(s).flatMap((r) => member(r));
    case 'answered':
      return s.holder === 'coordinator' ? member(s.coordinatorId) : member(s.managerId);
    case 'void':
      return [];
  }
}

export const RFI_ACTIONS = [
  'submit',
  'open',
  'forward',
  'answer',
  'return',
  'close',
  'reopen',
  'void',
] as const;
export const rfiActionSchema = z.enum(RFI_ACTIONS);
export type RfiAction = z.infer<typeof rfiActionSchema>;
export const RFI_ACTION_LABELS: Record<RfiAction, string> = {
  submit: 'Submit',
  open: 'Start review',
  forward: 'Send to reviewers',
  answer: 'Answer',
  return: 'Send back',
  close: 'Close RFI',
  reopen: 'Reopen',
  void: 'Void',
};

export interface RfiTransition {
  action: RfiAction;
  /** Eylemi yapabilen rol */
  by: RfiRole;
  from: RfiStatus;
  fromHolder?: RfiHolder;
  to: RfiStatus;
  toHolder: RfiHolder | null;
  /** Aynı eylemin birden çok hedefi olduğunda ayırt edici ad (ör. yönetici iki yere geri gönderir) */
  target?: string;
}

const T = (
  action: RfiAction,
  by: RfiRole,
  from: RfiStatus,
  fromHolder: RfiHolder | undefined,
  to: RfiStatus,
  toHolder: RfiHolder | null,
  target?: string,
): RfiTransition => ({
  action,
  by,
  from,
  ...(fromHolder && { fromHolder }),
  to,
  toHolder,
  ...(target && { target }),
});

/** Forma iş akışı tabloları (RFI Types: Default RFI Workflow / Workflow with RFI Coordinator) */
export const RFI_TRANSITIONS: Record<RfiWorkflow, readonly RfiTransition[]> = {
  default: [
    T('submit', 'creator', 'draft', undefined, 'submitted', 'manager'),
    T('submit', 'manager', 'draft', undefined, 'submitted', 'manager'),
    T('open', 'manager', 'submitted', undefined, 'in_review', 'reviewers'),
    T('return', 'manager', 'submitted', undefined, 'draft', null),
    T('close', 'manager', 'submitted', undefined, 'closed', null),
    T('answer', 'reviewer', 'in_review', 'reviewers', 'answered', 'manager'),
    T('return', 'reviewer', 'in_review', 'reviewers', 'submitted', 'manager'),
    T('close', 'manager', 'answered', 'manager', 'closed', null),
    T('return', 'manager', 'answered', 'manager', 'in_review', 'reviewers'),
  ],
  coordinator: [
    T('submit', 'creator', 'draft', undefined, 'submitted', 'manager'),
    T('submit', 'manager', 'draft', undefined, 'submitted', 'manager'),
    T('open', 'manager', 'submitted', undefined, 'in_review', 'coordinator'),
    T('return', 'manager', 'submitted', undefined, 'draft', null),
    T('close', 'manager', 'submitted', undefined, 'closed', null),
    T('forward', 'coordinator', 'in_review', 'coordinator', 'in_review', 'reviewers'),
    T('answer', 'coordinator', 'in_review', 'coordinator', 'answered', 'manager'),
    T('return', 'coordinator', 'in_review', 'coordinator', 'submitted', 'manager'),
    T('answer', 'reviewer', 'in_review', 'reviewers', 'answered', 'coordinator'),
    T('return', 'reviewer', 'in_review', 'reviewers', 'in_review', 'coordinator'),
    T('answer', 'coordinator', 'answered', 'coordinator', 'answered', 'manager'),
    T('return', 'coordinator', 'answered', 'coordinator', 'in_review', 'reviewers'),
    T('close', 'manager', 'answered', 'manager', 'closed', null),
    T('return', 'manager', 'answered', 'manager', 'answered', 'coordinator', 'coordinator_answer'),
    T('return', 'manager', 'answered', 'manager', 'in_review', 'coordinator', 'coordinator_review'),
  ],
};

/**
 * Kişinin yapabileceği geçişler. Zorunlu inceleyen yalnızca top kendisindeyken yanıtlar/geri
 * gönderir; "yanıtla" (inceleyenler → cevaplandı) API'de son zorunlu yanıtla kendiliğinden yapılır,
 * burada yanıtlamış inceleyen için görünür. Yeniden açma ayara, geçersiz sayma yöneticiye bağlı.
 */
export function rfiTransitions(
  s: RfiState,
  subject: Subject,
  level: RfiLevel,
  settings: RfiSettings = DEFAULT_RFI_SETTINGS,
): RfiTransition[] {
  if (s.deleted || level === 'none') return [];
  const roles = rfiRoles(s, subject, level);
  const out: RfiTransition[] = RFI_TRANSITIONS[s.workflow].filter(
    (t) =>
      t.from === s.status &&
      (!t.fromHolder || t.fromHolder === s.holder) &&
      roles.has(t.by) &&
      // İnceleyen eylemleri yalnızca topu tutan (yanıt bekleyen) zorunlu inceleyene
      (t.by !== 'reviewer' || pendingReviewers(s).includes(subject.userId)) &&
      // Taslağı gönderen oluşturan ya da yönetici; geri gönderilen taslağı oluşturan da gönderir
      (t.action !== 'submit' || roles.has('creator') || roles.has('manager')),
  );
  // "Yanıtla" (inceleyen) eylemi yanıtı kaydetmekle yapılır; ayrı bir düğme değildir
  const visible = out.filter((t) => !(t.action === 'answer' && t.by === 'reviewer'));
  if (s.status === 'closed' && s.reopenTo && settings.reopenClosed && roles.has('manager'))
    visible.push({
      action: 'reopen',
      by: 'manager',
      from: 'closed',
      to: s.reopenTo.status,
      toHolder: s.reopenTo.holder,
    });
  if (s.status !== 'closed' && s.status !== 'void' && roles.has('manager'))
    visible.push({ action: 'void', by: 'manager', from: s.status, to: 'void', toHolder: null });
  return visible;
}

/** Kişi kayıtla ilgili mi (oluşturan, yönetici, koordinatör, inceleyenler, izleyiciler, top) */
export function involvedInRfi(s: RfiState, subject: Subject): boolean {
  if (s.createdById === subject.userId) return true;
  const people = [s.managerId, s.coordinatorId, ...s.reviewers, ...s.optionalReviewers].filter(
    Boolean,
  );
  if (people.includes(subject.userId)) return true;
  return [...s.watchers, ...ballInCourt(s)].some((p) => appliesTo(p, subject));
}

/** RFI'yı görebilir mi (ADR 0030 §6) */
export function canViewRfi(
  s: RfiState,
  subject: Subject,
  level: RfiLevel,
  settings: RfiSettings = DEFAULT_RFI_SETTINGS,
): boolean {
  if (rfiAtLeast(level, 'manager')) return true;
  if (s.deleted) return s.createdById === subject.userId;
  if (s.status === 'draft')
    return s.createdById === subject.userId || s.managerId === subject.userId;
  if (involvedInRfi(s, subject)) return true;
  if (level === 'none') return false;
  if (s.status === 'closed' || s.status === 'void') return settings.closedVisibleToAll;
  return settings.openVisibleToReviewers && rfiAtLeast(level, 'reviewer');
}

/** Yanıt yazabilir mi: zorunlu inceleyen top kendisindeyken; isteğe bağlı inceleyen RFI açıkken */
export function canRespondRfi(s: RfiState, subject: Subject): boolean {
  if (s.deleted) return false;
  if (
    s.status === 'in_review' &&
    s.holder === 'reviewers' &&
    pendingReviewers(s).includes(subject.userId)
  )
    return true;
  // Zorunlu inceleyen, top hâlâ inceleyenlerdeyken yanıtını düzenleyebilir
  if (
    s.status === 'in_review' &&
    s.holder === 'reviewers' &&
    s.reviewers.includes(subject.userId) &&
    s.responded.includes(subject.userId)
  )
    return true;
  return RFI_OPEN_STATUSES.includes(s.status) && s.optionalReviewers.includes(subject.userId);
}

/** RFI alanlarını düzenleyebilir mi (başlık, soru, alanlar): taslakta oluşturan, açıkken yönetici */
export function canEditRfi(s: RfiState, subject: Subject, level: RfiLevel): boolean {
  if (s.deleted || s.status === 'closed' || s.status === 'void') return false;
  const roles = rfiRoles(s, subject, level);
  if (roles.has('manager')) return true;
  return s.status === 'draft' && roles.has('creator');
}

export const canCreateRfi = (level: RfiLevel) => rfiAtLeast(level, 'creator');

/**
 * Ek ekleyebilir mi (3.1c): RFI kapanmamışken düzenleyebilen (taslakta oluşturan, yönetici),
 * yanıt yazabilen inceleyen ya da top kendisindeki koordinatör. Kendi ekini bu durumda siler;
 * başkasınınkini yalnızca yönetici.
 */
export function canAttachRfi(s: RfiState, subject: Subject, level: RfiLevel): boolean {
  if (s.deleted || s.status === 'closed' || s.status === 'void') return false;
  if (canEditRfi(s, subject, level) || canRespondRfi(s, subject)) return true;
  return s.holder === 'coordinator' && s.coordinatorId === subject.userId;
}

// --- Tip başına alanlar (3.1e) ---

/** Tipte zorunlu yapılabilen standart alanlar (başlık, soru, yönetici her zaman gerekli) */
export const RFI_STANDARD_FIELDS = [
  'suggestedAnswer',
  'reviewers',
  'watchers',
  'dueDate',
  'location',
  'locationDetail',
  'priority',
  'costImpact',
  'scheduleImpact',
  'discipline',
  'category',
  'externalId',
] as const;
export type RfiStandardField = (typeof RFI_STANDARD_FIELDS)[number];
export const RFI_FIELD_LABELS: Record<RfiStandardField, string> = {
  suggestedAnswer: 'Suggested answer',
  reviewers: 'Reviewers',
  watchers: 'Watchers',
  dueDate: 'Due date',
  location: 'Location',
  locationDetail: 'Location detail',
  priority: 'Priority',
  costImpact: 'Cost impact',
  scheduleImpact: 'Schedule impact',
  discipline: 'Discipline',
  category: 'Category',
  externalId: 'External ID',
};
const isStandard = (k: string): k is RfiStandardField =>
  (RFI_STANDARD_FIELDS as readonly string[]).includes(k);

/** Tipin alan ayarı: `required` standart alan adı ya da tipteki özel alanın kimliği */
export const rfiTypeFieldsSchema = z
  .object({
    required: z.array(z.string()).max(100),
    custom: z.array(z.uuid()).max(100),
  })
  .refine((f) => f.required.every((k) => isStandard(k) || f.custom.includes(k)), {
    message: 'A required field is not in the type',
  });
export type RfiTypeFields = z.infer<typeof rfiTypeFieldsSchema>;
export const EMPTY_RFI_TYPE_FIELDS: RfiTypeFields = { required: [], custom: [] };

/** Zorunluluk denetimi için RFI'nın alan değerleri */
export type RfiFieldValues = Record<RfiStandardField, unknown> & {
  custom: Record<string, unknown>;
};

/** Eksik zorunlu alanların görünen adları (boşsa tamam) */
export function missingRfiFields(
  fields: RfiTypeFields,
  values: RfiFieldValues,
  customFields: readonly Pick<CustomField, 'id' | 'name'>[],
): string[] {
  const out: string[] = [];
  for (const key of fields.required) {
    if (isStandard(key)) {
      if (isEmptyValue(values[key])) out.push(RFI_FIELD_LABELS[key]);
    } else if (isEmptyValue(values.custom[key])) {
      out.push(customFields.find((f) => f.id === key)?.name ?? 'Custom field');
    }
  }
  return out;
}

export const rfiRequiredMessage = (missing: string[]) =>
  `Required fields are missing: ${missing.join(', ')}. You can save the RFI as a draft.`;

// --- API şemaları ---

const text = (max: number) => z.string().trim().max(max);
const memberId = z.uuid();
const memberList = z.array(memberId).max(RFI_LIMITS.reviewers);
const watcher = z.object({
  principalType: z.enum(['member', 'role', 'company']),
  principalId: z.uuid(),
});

export const rfiFieldsSchema = z.object({
  title: text(RFI_LIMITS.title).min(1, 'Title cannot be empty'),
  question: text(RFI_LIMITS.question).min(1, 'Question cannot be empty'),
  suggestedAnswer: text(RFI_LIMITS.question).nullable(),
  managerId: memberId.nullable(),
  coordinatorId: memberId.nullable(),
  reviewers: memberList,
  optionalReviewers: memberList,
  watchers: z.array(watcher).max(50),
  dueDate: z.iso.date().nullable(),
  locationId: z.uuid().nullable(),
  locationDetail: text(500).nullable(),
  costImpact: z.enum(RFI_IMPACTS).nullable(),
  scheduleImpact: z.enum(RFI_IMPACTS).nullable(),
  priority: z.enum(RFI_PRIORITIES).nullable(),
  discipline: text(100).nullable(),
  category: text(100).nullable(),
  externalId: text(100).nullable(),
  /** Özel alan değerleri; null değeri siler */
  custom: customValuesInputSchema,
});
export const createRfiSchema = rfiFieldsSchema.partial().extend({
  title: rfiFieldsSchema.shape.title,
  question: rfiFieldsSchema.shape.question,
  typeId: z.uuid().optional(),
  /** true: taslak; false: doğrudan gönder (yöneticiye) */
  draft: z.boolean().default(true),
});
export type CreateRfiInput = z.input<typeof createRfiSchema>;
export const updateRfiSchema = rfiFieldsSchema.partial().extend({ typeId: z.uuid().optional() });
export type UpdateRfiInput = z.infer<typeof updateRfiSchema>;

export const rfiTransitionRequestSchema = z.object({
  action: rfiActionSchema,
  /** Aynı eylemin birden çok hedefi varsa (`RfiTransition.target`) */
  target: z.string().max(40).optional(),
  /** Kapatma/koordinatör yanıtı: resmi yanıt metni; kapatmada seçilen yanıtlar */
  officialResponse: text(RFI_LIMITS.response).optional(),
  responseIds: z.array(z.uuid()).max(20).optional(),
  comment: text(2000).optional(),
});
export type RfiTransitionRequest = z.input<typeof rfiTransitionRequestSchema>;

export const rfiResponseRequestSchema = z.object({
  body: text(RFI_LIMITS.response).min(1, 'Response cannot be empty'),
});

const principal = z.object({
  principalType: z.enum(['member', 'role', 'company']),
  principalId: z.string(),
  name: z.string(),
});
export const rfiResponseSchema = z.object({
  id: z.uuid(),
  author: z.object({ id: z.uuid(), name: z.string() }),
  kind: z.enum(['reviewer', 'optional_reviewer', 'coordinator']),
  body: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type RfiResponse = z.infer<typeof rfiResponseSchema>;

export const rfiSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  number: z.number().int(),
  title: z.string(),
  status: rfiStatusSchema,
  holder: rfiHolderSchema.nullable(),
  type: z.object({ id: z.uuid(), name: z.string(), workflow: rfiWorkflowSchema }),
  question: z.string(),
  suggestedAnswer: z.string().nullable(),
  officialResponse: z.string().nullable(),
  officialResponseAt: z.iso.datetime().nullable(),
  manager: principal.nullable(),
  coordinator: principal.nullable(),
  reviewers: z.array(principal.extend({ responded: z.boolean(), skipped: z.boolean() })),
  optionalReviewers: z.array(principal),
  watchers: z.array(principal),
  ballInCourt: z.array(principal),
  dueDate: z.iso.date().nullable(),
  location: z.object({ id: z.uuid(), path: z.array(z.string()) }).nullable(),
  locationDetail: z.string().nullable(),
  costImpact: z.enum(RFI_IMPACTS).nullable(),
  scheduleImpact: z.enum(RFI_IMPACTS).nullable(),
  priority: z.enum(RFI_PRIORITIES).nullable(),
  discipline: z.string().nullable(),
  category: z.string().nullable(),
  externalId: z.string().nullable(),
  custom: z.record(z.string(), customValueSchema),
  createdBy: z.object({ id: z.uuid(), name: z.string() }),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  submittedAt: z.iso.datetime().nullable(),
  closedAt: z.iso.datetime().nullable(),
  can: z.object({
    edit: z.boolean(),
    respond: z.boolean(),
    attach: z.boolean(),
    /** RFI yöneticisi: başkasının ekini/referansını kaldırır */
    manage: z.boolean(),
    comment: z.boolean(),
    skipReviewers: z.boolean(),
    transitions: z.array(
      z.object({
        action: rfiActionSchema,
        target: z.string().optional(),
        to: rfiStatusSchema,
        toHolder: rfiHolderSchema.nullable(),
      }),
    ),
  }),
});
export type Rfi = z.infer<typeof rfiSchema>;

export const rfiListSchema = z.object({ items: z.array(rfiSchema), canCreate: z.boolean() });

export const rfiActivitySchema = z.object({
  id: z.string(),
  kind: z.string(),
  actor: z.object({ id: z.uuid(), name: z.string() }),
  createdAt: z.iso.datetime(),
  data: z.record(z.string(), z.unknown()),
});
/** Bağlı proje dosyası (3.1c); yalnızca klasörünü görebilene listelenir */
export const rfiReferenceSchema = z.object({
  id: z.uuid(),
  documentId: z.uuid(),
  folderId: z.uuid(),
  name: z.string(),
  latestVersionId: z.uuid().nullable(),
  latestVersionNumber: z.number().int().nullable(),
  createdBy: z.object({ id: z.uuid(), name: z.string() }),
  createdAt: z.iso.datetime(),
});
export type RfiReference = z.infer<typeof rfiReferenceSchema>;
export const addRfiReferenceSchema = z.object({ documentId: z.uuid() });

export const rfiDetailSchema = z.object({
  rfi: rfiSchema,
  responses: z.array(rfiResponseSchema),
  attachments: z.array(attachmentSchema),
  references: z.array(rfiReferenceSchema),
  activity: z.array(rfiActivitySchema),
});
export type RfiDetail = z.infer<typeof rfiDetailSchema>;

export const rfiTypeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  workflow: rfiWorkflowSchema,
  active: z.boolean(),
  isDefault: z.boolean(),
  defaults: z.object({
    managerId: z.uuid().nullable(),
    coordinatorId: z.uuid().nullable(),
    reviewers: z.array(z.uuid()),
    optionalReviewers: z.array(z.uuid()),
    watchers: z.array(watcher),
    dueDays: z.number().int().min(0).max(365).nullable(),
  }),
  fields: rfiTypeFieldsSchema,
});
export type RfiType = z.infer<typeof rfiTypeSchema>;
const rfiTypeFields = z.object({
  name: text(100).min(1, 'Name cannot be empty'),
  workflow: rfiWorkflowSchema,
  active: z.boolean(),
  isDefault: z.boolean(),
  defaults: rfiTypeSchema.shape.defaults.partial(),
  fields: rfiTypeFieldsSchema,
});
export const saveRfiTypeSchema = rfiTypeFields.extend({
  active: z.boolean().default(true),
  isDefault: z.boolean().default(false),
  defaults: rfiTypeSchema.shape.defaults.partial().default({}),
  fields: rfiTypeFieldsSchema.default(EMPTY_RFI_TYPE_FIELDS),
});
export type SaveRfiTypeInput = z.input<typeof saveRfiTypeSchema>;
/** Düzenleme: verilmeyen alan değişmez (varsayılanlı şemadan türetilmez, bkz. CLAUDE.md) */
export const updateRfiTypeSchema = rfiTypeFields.partial();
export type UpdateRfiTypeInput = z.infer<typeof updateRfiTypeSchema>;

export const rfiSettingsSchema = z.object({
  reopenClosed: z.boolean(),
  closedVisibleToAll: z.boolean(),
  openVisibleToReviewers: z.boolean(),
  editOfficialResponse: z.boolean(),
});
export const rfiConfigSchema = z.object({
  types: z.array(rfiTypeSchema),
  customFields: z.array(customFieldSchema),
  settings: rfiSettingsSchema,
  level: rfiLevelSchema,
});
export type RfiConfig = z.infer<typeof rfiConfigSchema>;

// --- Dışa aktarma (3.1e) ---

export const RFI_EXPORT_LIMITS = { xlsx: 10_000, pdfSummary: 1000, pdfDetail: 300 } as const;

export const rfiExportSchema = z
  .object({
    format: z.enum(['xlsx', 'pdf']),
    /** Özet (tablo) ya da ayrıntılı (RFI başına bölüm; yalnızca PDF) */
    layout: z.enum(['summary', 'detail']).default('summary'),
    title: z.string().trim().min(1, 'Title cannot be empty').max(200).default('RFI report'),
    /** Seçilen RFI'lar; verilmezse görebildiği tümü */
    ids: z.array(z.uuid()).max(RFI_EXPORT_LIMITS.xlsx).optional(),
    options: z
      .object({
        cover: z.boolean().default(true),
        customFields: z.boolean().default(true),
        responses: z.boolean().default(true),
        comments: z.boolean().default(true),
        photos: z.boolean().default(true),
      })
      .prefault({}),
  })
  .refine((e) => e.format === 'pdf' || e.layout === 'summary', {
    message: 'The detailed report is only available as PDF',
    path: ['layout'],
  });
export type RfiExportInput = z.input<typeof rfiExportSchema>;
