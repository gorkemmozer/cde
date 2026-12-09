// RFI (dilim 3.1a, ADR 0030): erişim, satır → kural durumu, görünürlük, API biçimi, ball in court.
import {
  ballInCourt,
  canEditRfi,
  canAttachRfi,
  canRespondRfi,
  type CustomValue,
  canViewRfi,
  DEFAULT_RFI_SETTINGS,
  pendingReviewers,
  rfiAtLeast,
  rfiRoles,
  rfiTransitions,
  RFI_LIMITS,
  type PrincipalType,
  type Rfi,
  type RfiHolder,
  type RfiLevel,
  type RfiSettings,
  type RfiState,
  type RfiStatus,
  type RfiWorkflow,
  type Subject,
} from '@cde/shared';
import type { Prisma, PrismaClient } from '@cde/db';
import { requireProjectAccess, type Actor } from '../access/access.js';
import { displayName, principalNames } from '../access/principals.js';
import { loadToolLevel } from '../access/tools.js';
import { HttpError, notFound } from '../http/errors.js';
import { loadLocations } from '../routes/locations.js';
import { issueLocation } from '../issues/service.js';

type Db = PrismaClient | Prisma.TransactionClient;
type Tx = Prisma.TransactionClient;

export interface RfiAccess {
  subject: Subject;
  level: RfiLevel;
  settings: RfiSettings;
}

export async function loadRfiSettings(db: Db, projectId: string): Promise<RfiSettings> {
  const row = await db.rfiSettings.findUnique({ where: { projectId } });
  return row
    ? {
        reopenClosed: row.reopenClosed,
        closedVisibleToAll: row.closedVisibleToAll,
        openVisibleToReviewers: row.openVisibleToReviewers,
        editOfficialResponse: row.editOfficialResponse,
      }
    : DEFAULT_RFI_SETTINGS;
}

/** Projedeki RFI seviyem ve ayarlar (üye olmayana 404) */
export async function rfiAccess(db: Db, actor: Actor, projectId: string): Promise<RfiAccess> {
  const subject = await requireProjectAccess(db as PrismaClient, actor, projectId, 'project.read');
  const [level, settings] = await Promise.all([
    loadToolLevel(db, projectId, 'rfis', subject),
    loadRfiSettings(db, projectId),
  ]);
  return { subject, level, settings };
}

export const rfiInclude = {
  participants: true,
  createdBy: { select: { id: true, name: true, username: true } },
  rfi: { include: { type: { select: { id: true, name: true, workflow: true, fields: true } } } },
  rfiResponses: { select: { authorId: true } },
} as const satisfies Prisma.RecordInclude;
export type RfiRow = Prisma.RecordGetPayload<{ include: typeof rfiInclude }>;

const ids = (row: RfiRow, kind: string) =>
  row.participants
    .filter((p) => p.kind === kind && p.principalType === 'member')
    .map((p) => p.principalId);

/** Satırdan kural durumu */
export function rfiState(row: RfiRow): RfiState {
  const rfi = row.rfi;
  if (!rfi) throw new Error(`RFI fields missing: ${row.id}`);
  return {
    status: row.status as RfiStatus,
    holder: (rfi.holder as RfiHolder | null) ?? null,
    workflow: rfi.workflow as RfiWorkflow,
    createdById: row.createdById,
    managerId: ids(row, 'manager')[0] ?? null,
    coordinatorId: ids(row, 'coordinator')[0] ?? null,
    reviewers: ids(row, 'reviewer'),
    optionalReviewers: ids(row, 'optional_reviewer'),
    responded: row.rfiResponses.map((r) => r.authorId),
    skipped: rfi.skipped,
    watchers: row.participants
      .filter((p) => p.kind === 'watcher' && p.principalType !== 'all')
      .map((p) => ({
        principalType: p.principalType as Exclude<PrincipalType, 'all'>,
        principalId: p.principalId,
      })),
    reopenTo: (rfi.reopenTo as RfiState['reopenTo']) ?? null,
    deleted: row.deletedAt !== null,
  };
}

/** Görebildiği RFI (göremediği, başka araca ait ya da yok: 404) */
export async function loadVisibleRfi(db: Db, actor: Actor, recordId: string) {
  const row = await db.record.findUnique({ where: { id: recordId }, include: rfiInclude });
  if (!row || row.tool !== 'rfis' || !row.rfi) throw notFound('RFI');
  const access = await rfiAccess(db, actor, row.projectId).catch(() => {
    throw notFound('RFI');
  });
  const state = rfiState(row);
  if (!canViewRfi(state, access.subject, access.level, access.settings)) throw notFound('RFI');
  return { row, state, ...access };
}

/** Kayıtları API biçimine çevirir; adlar ve konum yolları toplu çözülür */
export async function toRfis(db: Db, rows: RfiRow[], access: RfiAccess): Promise<Rfi[]> {
  if (!rows.length) return [];
  const projectId = rows[0]?.projectId ?? '';
  const states = rows.map(rfiState);
  const refs = states.flatMap((s) => [
    ...[s.managerId, s.coordinatorId, ...s.reviewers, ...s.optionalReviewers]
      .filter((x): x is string => !!x)
      .map((id) => ({ principalType: 'member' as const, principalId: id })),
    ...s.watchers,
    ...ballInCourt(s),
  ]);
  const nameOf = await principalNames(db, projectId, refs);
  const locations = rows.some((r) => r.rfi?.locationId) ? await loadLocations(db, projectId) : [];
  const ref = (p: { principalType: PrincipalType; principalId: string }) => ({
    principalType: p.principalType as 'member' | 'role' | 'company',
    principalId: p.principalId,
    name: nameOf(p.principalType, p.principalId) ?? '—',
  });
  const member = (id: string | null) =>
    id ? ref({ principalType: 'member', principalId: id }) : null;
  return rows.map((row, i) => {
    const s = states[i] as RfiState;
    const rfi = row.rfi;
    if (!rfi) throw new Error(`RFI fields missing: ${row.id}`);
    const loc = rfi.locationId ? issueLocation(rfi.locationId, locations) : null;
    const roles = rfiRoles(s, access.subject, access.level);
    return {
      id: row.id,
      projectId: row.projectId,
      number: row.number,
      title: row.title,
      status: s.status,
      holder: s.holder,
      type: { id: rfi.type.id, name: rfi.type.name, workflow: s.workflow },
      question: rfi.question,
      suggestedAnswer: rfi.suggestedAnswer,
      officialResponse: rfi.officialResponse,
      officialResponseAt: rfi.officialResponseAt?.toISOString() ?? null,
      manager: member(s.managerId),
      coordinator: member(s.coordinatorId),
      reviewers: s.reviewers.map((id) => ({
        ...ref({ principalType: 'member', principalId: id }),
        responded: s.responded.includes(id),
        skipped: s.skipped.includes(id),
      })),
      optionalReviewers: s.optionalReviewers.map((id) =>
        ref({ principalType: 'member', principalId: id }),
      ),
      watchers: s.watchers.map(ref),
      ballInCourt: ballInCourt(s).map(ref),
      dueDate: rfi.dueDate ? rfi.dueDate.toISOString().slice(0, 10) : null,
      location: loc && { id: loc.id, path: loc.path },
      locationDetail: rfi.locationDetail,
      costImpact: (rfi.costImpact as Rfi['costImpact']) ?? null,
      scheduleImpact: (rfi.scheduleImpact as Rfi['scheduleImpact']) ?? null,
      priority: (rfi.priority as Rfi['priority']) ?? null,
      discipline: rfi.discipline,
      category: rfi.category,
      externalId: rfi.externalId,
      custom: (rfi.custom && typeof rfi.custom === 'object' && !Array.isArray(rfi.custom)
        ? rfi.custom
        : {}) as Record<string, CustomValue>,
      createdBy: { id: row.createdBy.id, name: displayName(row.createdBy) },
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      submittedAt: rfi.submittedAt?.toISOString() ?? null,
      closedAt: rfi.closedAt?.toISOString() ?? null,
      can: {
        edit: canEditRfi(s, access.subject, access.level),
        respond: canRespondRfi(s, access.subject),
        attach: canAttachRfi(s, access.subject, access.level),
        manage: roles.has('manager'),
        comment: !s.deleted && s.status !== 'void',
        skipReviewers:
          roles.has('manager') &&
          s.status === 'in_review' &&
          s.holder === 'reviewers' &&
          pendingReviewers(s).length > 0,
        transitions: rfiTransitions(s, access.subject, access.level, access.settings).map((t) => ({
          action: t.action,
          ...(t.target && { target: t.target }),
          to: t.to,
          toHolder: t.toHolder,
        })),
      },
    };
  });
}

/** Ball in court katılımcılarını (assignee) duruma göre yeniden yazar */
export async function syncBallInCourt(tx: Tx, recordId: string, state: RfiState) {
  await tx.recordParticipant.deleteMany({ where: { recordId, kind: 'assignee' } });
  const bic = ballInCourt(state);
  if (bic.length)
    await tx.recordParticipant.createMany({
      data: bic.map((p) => ({ recordId, kind: 'assignee' as const, ...p })),
      skipDuplicates: true,
    });
}

/** Kişi katılımcılarını (yönetici, koordinatör, inceleyenler, izleyiciler) yazar */
export async function writePeople(
  tx: Tx,
  recordId: string,
  p: {
    managerId?: string | null | undefined;
    coordinatorId?: string | null | undefined;
    reviewers?: readonly string[] | undefined;
    optionalReviewers?: readonly string[] | undefined;
    watchers?:
      readonly { principalType: 'member' | 'role' | 'company'; principalId: string }[] | undefined;
  },
) {
  const replace = async (
    kind: 'manager' | 'coordinator' | 'reviewer' | 'optional_reviewer' | 'watcher',
    entries: readonly { principalType: 'member' | 'role' | 'company'; principalId: string }[],
  ) => {
    await tx.recordParticipant.deleteMany({ where: { recordId, kind } });
    if (entries.length)
      await tx.recordParticipant.createMany({
        data: entries.map((e) => ({ recordId, kind, ...e })),
        skipDuplicates: true,
      });
  };
  const m = (id: string) => ({ principalType: 'member' as const, principalId: id });
  if (p.managerId !== undefined) await replace('manager', p.managerId ? [m(p.managerId)] : []);
  if (p.coordinatorId !== undefined)
    await replace('coordinator', p.coordinatorId ? [m(p.coordinatorId)] : []);
  if (p.reviewers !== undefined) await replace('reviewer', [...new Set(p.reviewers)].map(m));
  if (p.optionalReviewers !== undefined)
    await replace('optional_reviewer', [...new Set(p.optionalReviewers)].map(m));
  if (p.watchers !== undefined) await replace('watcher', p.watchers);
}

/**
 * Kişi seçimlerini doğrular: yönetici RFI yöneticisi, koordinatör koordinatör+, inceleyenler
 * inceleyen+ seviyesinde proje üyesi olmalı (Forma: rol izinleri önceden verilir).
 */
export async function assertRfiPeople(
  db: Db,
  projectId: string,
  p: {
    managerId?: string | null | undefined;
    coordinatorId?: string | null | undefined;
    reviewers?: readonly string[] | undefined;
    optionalReviewers?: readonly string[] | undefined;
  },
) {
  const all = [
    ...(p.managerId ? [p.managerId] : []),
    ...(p.coordinatorId ? [p.coordinatorId] : []),
    ...(p.reviewers ?? []),
    ...(p.optionalReviewers ?? []),
  ];
  if ((p.reviewers?.length ?? 0) > RFI_LIMITS.reviewers)
    throw new HttpError(400, 'too_many_reviewers', `At most ${RFI_LIMITS.reviewers} reviewers`);
  if (!all.length) return;
  const members = await db.projectMember.findMany({
    where: { projectId, userId: { in: [...new Set(all)] }, project: { archivedAt: null } },
    select: { userId: true, isAdmin: true, companyId: true, roles: { select: { roleId: true } } },
  });
  const levelOf = async (userId: string): Promise<RfiLevel> => {
    const m = members.find((x) => x.userId === userId);
    if (!m) return 'none';
    return loadToolLevel(db, projectId, 'rfis', {
      userId,
      isAdmin: m.isAdmin,
      companyId: m.companyId,
      roleIds: m.roles.map((r) => r.roleId),
    });
  };
  const need = async (id: string | null | undefined, min: RfiLevel, what: string) => {
    if (!id) return;
    if (!rfiAtLeast(await levelOf(id), min))
      throw new HttpError(
        400,
        'invalid_participant',
        `The person chosen as ${what} does not have enough RFI permission`,
      );
  };
  await need(p.managerId, 'manager', 'RFI manager');
  await need(p.coordinatorId, 'coordinator', 'coordinator');
  for (const r of [...(p.reviewers ?? []), ...(p.optionalReviewers ?? [])])
    await need(r, 'reviewer', 'reviewer');
}

export const ensureDefaultRfiType = async (db: PrismaClient, projectId: string) => {
  if (await db.rfiType.count({ where: { projectId } })) return;
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rfi-types:${projectId}`}))`;
    if (await tx.rfiType.count({ where: { projectId } })) return;
    await tx.rfiType.create({
      data: {
        projectId,
        name: 'General',
        nameSearch: 'general',
        workflow: 'default',
        isDefault: true,
      },
    });
  });
};
