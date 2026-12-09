// RFI uç noktaları (dilim 3.1a, ADR 0030): yapılandırma, tipler, ayarlar, oluşturma, liste, ayrıntı,
// düzenleme, iş akışı geçişleri, yanıtlar, inceleyen atlama, yorumlar.
import {
  addRfiReferenceSchema,
  createCustomFieldSchema,
  customFieldSchema,
  isListKind,
  updateCustomFieldSchema,
  type CustomFieldKind,
  canAttachRfi,
  canCreateRfi,
  canEditRfi,
  canRespondRfi,
  canViewRfi,
  createCommentSchema,
  createRfiSchema,
  pendingReviewers,
  rfiConfigSchema,
  rfiDetailSchema,
  rfiListSchema,
  rfiRoles,
  rfiSchema,
  rfiSettingsSchema,
  rfiTransitionRequestSchema,
  rfiTransitions,
  rfiTypeSchema,
  rfiResponseRequestSchema,
  RFI_TRANSITIONS,
  saveRfiTypeSchema,
  searchKey,
  sortByName,
  updateRfiSchema,
  updateRfiTypeSchema,
  type RfiState,
  type RfiTypeFields,
  type RfiStatus,
  type RfiType,
  type RfiWorkflow,
} from '@cde/shared';
import { Prisma, type PrismaClient } from '@cde/db';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getActor, type Actor } from '../access/access.js';
import { audit } from '../access/audit.js';
import { assertPrincipal, displayName } from '../access/principals.js';
import { conflict, forbidden, HttpError, notFound } from '../http/errors.js';
import type { JobQueue } from '../infra/jobs.js';
import { createRecord, notifyRecord, queueEmails, withRecordRetry } from '../records/service.js';
import {
  assertRfiPeople,
  ensureDefaultRfiType,
  loadRfiSettings,
  loadVisibleRfi,
  rfiAccess,
  rfiInclude,
  rfiState,
  syncBallInCourt,
  toRfis,
  writePeople,
} from '../rfis/service.js';
import { mergeCustomValues } from '../issues/config.js';
import { documentVisibility } from '../issues/service.js';
import {
  assertNoMissing,
  customValues,
  loadRfiCustomFields,
  missingFor,
  typeFields,
} from '../rfis/fields.js';
import { toAttachment } from './issues.js';
import type { UserStore } from './me.js';

type Tx = Prisma.TransactionClient;
const projectParams = z.object({ projectId: z.uuid() });
const idParams = z.object({ id: z.uuid() });
const badRequest = (code: string, message: string) => new HttpError(400, code, message);
const dateIn = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00Z`) : null);

const typeDefaults = (v: unknown): RfiType['defaults'] => {
  const d = (v && typeof v === 'object' ? v : {}) as Partial<RfiType['defaults']>;
  return {
    managerId: d.managerId ?? null,
    coordinatorId: d.coordinatorId ?? null,
    reviewers: d.reviewers ?? [],
    optionalReviewers: d.optionalReviewers ?? [],
    watchers: d.watchers ?? [],
    dueDays: d.dueDays ?? null,
  };
};
const toType = (t: {
  id: string;
  name: string;
  workflow: string;
  active: boolean;
  isDefault: boolean;
  defaults: unknown;
  fields: unknown;
}): RfiType => ({
  id: t.id,
  name: t.name,
  workflow: t.workflow as RfiWorkflow,
  active: t.active,
  isDefault: t.isDefault,
  defaults: typeDefaults(t.defaults),
  fields: typeFields(t.fields),
});

export function rfiRoutes({
  db,
  users,
  jobs,
}: {
  db: PrismaClient;
  users: UserStore;
  jobs: JobQueue;
}) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    /** Tip ve ayar değişiklikleri: proje yöneticisi (RFI aracında `admin`) */
    const requireRfiAdmin = async (actor: Actor, projectId: string) => {
      const access = await rfiAccess(db, actor, projectId);
      if (access.level !== 'admin') throw forbidden();
      return access;
    };

    const loadRow = (tx: Tx | PrismaClient, id: string) =>
      tx.record.findUniqueOrThrow({ where: { id }, include: rfiInclude });

    // --- Yapılandırma, tipler, ayarlar ---

    r.get(
      '/projects/:projectId/rfi-config',
      { schema: { params: projectParams, response: { 200: rfiConfigSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const access = await rfiAccess(db, actor, projectId);
        if (access.level === 'none') throw forbidden();
        await ensureDefaultRfiType(db, projectId);
        const types = await db.rfiType.findMany({ where: { projectId } });
        return {
          types: sortByName(types)
            .filter((t) => access.level === 'admin' || t.active)
            .map(toType),
          customFields: await loadRfiCustomFields(db, projectId),
          settings: access.settings,
          level: access.level,
        };
      },
    );

    /** Tipteki özel alanlar bu projenin alanları olmalı */
    const assertTypeFields = async (projectId: string, f: RfiTypeFields | undefined) => {
      if (!f?.custom.length) return;
      const n = await db.rfiCustomField.count({ where: { projectId, id: { in: f.custom } } });
      if (n !== new Set(f.custom).size) throw badRequest('invalid_field', 'Custom field not found');
    };

    const assertTypePeople = async (
      projectId: string,
      d: Parameters<typeof assertRfiPeople>[2] & {
        watchers?:
          | readonly { principalType: 'member' | 'role' | 'company'; principalId: string }[]
          | undefined;
      },
    ) => {
      await assertRfiPeople(db, projectId, d);
      for (const w of d.watchers ?? [])
        await assertPrincipal(db, projectId, w.principalType, w.principalId);
    };

    r.post(
      '/projects/:projectId/rfi-types',
      {
        schema: {
          params: projectParams,
          body: saveRfiTypeSchema,
          response: { 201: rfiTypeSchema },
        },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        await requireRfiAdmin(actor, projectId);
        await ensureDefaultRfiType(db, projectId);
        const b = request.body;
        await assertTypePeople(projectId, b.defaults);
        await assertTypeFields(projectId, b.fields);
        const created = await db.$transaction(async (tx) => {
          if ((await tx.rfiType.count({ where: { projectId } })) >= 200)
            throw badRequest('too_many_types', 'At most 200 RFI types');
          if (b.isDefault)
            await tx.rfiType.updateMany({ where: { projectId }, data: { isDefault: false } });
          const t = await tx.rfiType.create({
            data: {
              projectId,
              name: b.name,
              nameSearch: searchKey(b.name),
              workflow: b.workflow,
              active: b.active,
              isDefault: b.isDefault,
              defaults: typeDefaults(b.defaults) as Prisma.InputJsonObject,
              fields: b.fields as Prisma.InputJsonObject,
            },
          });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'rfi_type.create',
            entityType: 'rfi_type',
            entityId: t.id,
            data: { name: b.name, workflow: b.workflow },
          });
          return t;
        });
        return reply.code(201).send(toType(created));
      },
    );

    r.patch(
      '/rfi-types/:id',
      {
        schema: {
          params: idParams,
          body: updateRfiTypeSchema,
          response: { 200: rfiTypeSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const row = await db.rfiType.findUnique({ where: { id: request.params.id } });
        if (!row) throw notFound('RFI type');
        await requireRfiAdmin(actor, row.projectId).catch((err: unknown) => {
          throw err instanceof HttpError && err.statusCode === 404 ? notFound('RFI type') : err;
        });
        const b = request.body;
        if (b.defaults) await assertTypePeople(row.projectId, b.defaults);
        await assertTypeFields(row.projectId, b.fields);
        // Varsayılan tip pasife alınamaz, varsayılanlıktan doğrudan çıkarılamaz (başkası varsayılan yapılır)
        if ((row.isDefault && b.active === false) || (row.isDefault && b.isDefault === false))
          throw conflict(
            'The default type cannot be deactivated; make another type the default first',
          );
        const updated = await db.$transaction(async (tx) => {
          if (b.isDefault)
            await tx.rfiType.updateMany({
              where: { projectId: row.projectId },
              data: { isDefault: false },
            });
          const t = await tx.rfiType.update({
            where: { id: row.id },
            data: {
              ...(b.name !== undefined && { name: b.name, nameSearch: searchKey(b.name) }),
              ...(b.workflow !== undefined && { workflow: b.workflow }),
              ...(b.active !== undefined && { active: b.active }),
              ...(b.isDefault !== undefined && { isDefault: b.isDefault }),
              ...(b.fields !== undefined && { fields: b.fields as Prisma.InputJsonObject }),
              ...(b.defaults !== undefined && {
                defaults: {
                  ...typeDefaults(row.defaults),
                  ...b.defaults,
                } as Prisma.InputJsonObject,
              }),
            },
          });
          await audit(tx, {
            projectId: row.projectId,
            actorId: actor.id,
            action: 'rfi_type.update',
            entityType: 'rfi_type',
            entityId: row.id,
            data: { fields: Object.keys(b) },
          });
          return t;
        });
        return toType(updated);
      },
    );

    r.put(
      '/projects/:projectId/rfi-settings',
      {
        schema: {
          params: projectParams,
          body: rfiSettingsSchema.partial(),
          response: { 200: rfiSettingsSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        await requireRfiAdmin(actor, projectId);
        const next = { ...(await loadRfiSettings(db, projectId)) };
        for (const [k, val] of Object.entries(request.body))
          if (typeof val === 'boolean') next[k as keyof typeof next] = val;
        await db.$transaction(async (tx) => {
          await tx.rfiSettings.upsert({
            where: { projectId },
            create: { projectId, ...next },
            update: next,
          });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'rfi.settings',
            entityType: 'project',
            entityId: projectId,
            data: request.body,
          });
        });
        return next;
      },
    );

    // --- RFI'lar ---

    r.post(
      '/projects/:projectId/rfis',
      { schema: { params: projectParams, body: createRfiSchema, response: { 201: rfiSchema } } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const access = await rfiAccess(db, actor, projectId);
        if (!canCreateRfi(access.level)) throw forbidden();
        await ensureDefaultRfiType(db, projectId);
        const b = request.body;
        const type = b.typeId
          ? await db.rfiType.findUnique({ where: { id: b.typeId } })
          : await db.rfiType.findFirst({ where: { projectId, isDefault: true } });
        if (!type || type.projectId !== projectId)
          throw badRequest('invalid_type', 'RFI type not found');
        if (!type.active)
          throw badRequest('inactive_type', 'This type is inactive; an RFI cannot be created');
        const d = typeDefaults(type.defaults);
        const people = {
          managerId: b.managerId !== undefined ? b.managerId : d.managerId,
          coordinatorId:
            type.workflow === 'coordinator'
              ? b.coordinatorId !== undefined
                ? b.coordinatorId
                : d.coordinatorId
              : null,
          reviewers: b.reviewers ?? d.reviewers,
          optionalReviewers: b.optionalReviewers ?? d.optionalReviewers,
          watchers: b.watchers ?? d.watchers,
        };
        await assertRfiPeople(db, projectId, people);
        for (const w of people.watchers)
          await assertPrincipal(db, projectId, w.principalType, w.principalId);
        if (b.locationId) await assertLocation(db, projectId, b.locationId);
        if (!b.draft && !people.managerId)
          throw badRequest('manager_required', 'Choose an RFI manager to submit');
        const customFields = await loadRfiCustomFields(db, projectId);
        const custom = b.custom
          ? mergeCustomValues({}, b.custom, typeFields(type.fields), customFields).values
          : {};

        const { id, emailIds } = await withRecordRetry(() =>
          db.$transaction(async (tx) => {
            const submitted = !b.draft;
            const record = await createRecord(tx, {
              projectId,
              tool: 'rfis',
              title: b.title,
              status: submitted ? 'submitted' : 'draft',
              createdById: actor.id,
              published: submitted,
              participants: [],
            });
            await writePeople(tx, record.id, people);
            await tx.rfi.create({
              data: {
                recordId: record.id,
                typeId: type.id,
                workflow: type.workflow,
                holder: submitted ? 'manager' : null,
                question: b.question,
                suggestedAnswer: b.suggestedAnswer ?? null,
                dueDate: dateIn(b.dueDate) ?? (submitted ? dueFrom(d.dueDays) : null),
                locationId: b.locationId ?? null,
                locationDetail: b.locationDetail ?? null,
                costImpact: b.costImpact ?? null,
                scheduleImpact: b.scheduleImpact ?? null,
                priority: b.priority ?? null,
                discipline: b.discipline ?? null,
                category: b.category ?? null,
                externalId: b.externalId ?? null,
                custom: custom as Prisma.InputJsonObject,
              },
            });
            const row = await loadRow(tx, record.id);
            // Doğrudan gönderilen RFI'da tipin zorunlu alanları dolu olmalı (taslak serbest)
            if (submitted) assertNoMissing(missingFor(row, customFields));
            await syncBallInCourt(tx, record.id, rfiState(row));
            await audit(tx, {
              projectId,
              actorId: actor.id,
              action: 'rfi.create',
              entityType: 'record',
              entityId: record.id,
              data: { number: record.number, title: record.title, submitted },
            });
            const emailIds = submitted
              ? await notifyRecord(tx, {
                  recordId: record.id,
                  kind: 'record.published',
                  actorId: actor.id,
                })
              : [];
            return { id: record.id, emailIds };
          }),
        );
        await queueEmails(jobs, request.log, emailIds);
        const [rfi] = await toRfis(db, [await loadRow(db, id)], access);
        if (!rfi) throw notFound('RFI');
        return reply.code(201).send(rfi);
      },
    );

    r.get(
      '/projects/:projectId/rfis',
      { schema: { params: projectParams, response: { 200: rfiListSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const access = await rfiAccess(db, actor, projectId);
        const rows = await db.record.findMany({
          where: { projectId, tool: 'rfis', deletedAt: null },
          include: rfiInclude,
          orderBy: { number: 'desc' },
        });
        const visible = rows.filter((row) =>
          canViewRfi(rfiState(row), access.subject, access.level, access.settings),
        );
        return { items: await toRfis(db, visible, access), canCreate: canCreateRfi(access.level) };
      },
    );

    r.get(
      '/rfis/:id',
      { schema: { params: idParams, response: { 200: rfiDetailSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const v = await loadVisibleRfi(db, actor, request.params.id);
        const [rfi] = await toRfis(db, [v.row], v);
        if (!rfi) throw notFound('RFI');
        const user = { select: { id: true, name: true, username: true } } as const;
        const [responses, activity, comments, attachments, refs] = await Promise.all([
          db.rfiResponse.findMany({
            where: { recordId: v.row.id },
            include: { author: user },
            orderBy: { createdAt: 'asc' },
          }),
          db.recordActivity.findMany({
            where: { recordId: v.row.id },
            include: { actor: user },
            orderBy: { createdAt: 'asc' },
          }),
          db.recordComment.findMany({
            where: { recordId: v.row.id, deletedAt: null },
            include: { author: user },
            orderBy: { createdAt: 'asc' },
          }),
          db.recordAttachment.findMany({
            where: { recordId: v.row.id, deletedAt: null },
            include: { createdBy: user },
            orderBy: { createdAt: 'asc' },
          }),
          db.recordReference.findMany({
            where: { recordId: v.row.id },
            include: {
              createdBy: user,
              document: {
                select: {
                  id: true,
                  name: true,
                  folderId: true,
                  versions: {
                    orderBy: { number: 'desc' },
                    take: 1,
                    select: { id: true, number: true },
                  },
                },
              },
            },
            orderBy: { createdAt: 'asc' },
          }),
        ]);
        // Dosya adı yalnızca klasörünü görebilene (referans listesi ve etkinlik, 2.12)
        const refDocIds = activity
          .map((a) => (a.data as { documentId?: unknown } | null)?.documentId)
          .filter((d): d is string => typeof d === 'string');
        const visible = await documentVisibility(db, v.row.projectId, v.subject, [
          ...refs.map((x) => x.documentId),
          ...refDocIds,
        ]);
        const docNames = new Map(
          (
            await db.document.findMany({
              where: { id: { in: refDocIds.filter(visible) } },
              select: { id: true, name: true },
            })
          ).map((d) => [d.id, d.name]),
        );
        return {
          rfi,
          responses: responses.map((x) => ({
            id: x.id,
            author: { id: x.author.id, name: displayName(x.author) },
            kind: x.kind as 'reviewer' | 'optional_reviewer' | 'coordinator',
            body: x.body,
            createdAt: x.createdAt.toISOString(),
            updatedAt: x.updatedAt.toISOString(),
          })),
          attachments: attachments.map(toAttachment),
          references: refs
            .filter((x) => visible(x.documentId))
            .map((x) => ({
              id: x.id,
              documentId: x.documentId,
              folderId: x.document.folderId,
              name: x.document.name,
              latestVersionId: x.document.versions[0]?.id ?? null,
              latestVersionNumber: x.document.versions[0]?.number ?? null,
              createdBy: { id: x.createdBy.id, name: displayName(x.createdBy) },
              createdAt: x.createdAt.toISOString(),
            })),
          activity: [
            ...activity.map((a) => ({
              id: `a${a.id}`,
              kind: a.kind,
              actor: { id: a.actor.id, name: displayName(a.actor) },
              createdAt: a.createdAt.toISOString(),
              data: withDocumentName((a.data ?? {}) as Record<string, unknown>, docNames),
            })),
            ...comments.map((c) => ({
              id: `c${c.id}`,
              kind: 'comment',
              actor: { id: c.author.id, name: displayName(c.author) },
              createdAt: c.createdAt.toISOString(),
              data: { body: c.body },
            })),
          ].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
        };
      },
    );

    r.patch(
      '/rfis/:id',
      { schema: { params: idParams, body: updateRfiSchema, response: { 200: rfiSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const v = await loadVisibleRfi(db, actor, request.params.id);
        if (!canEditRfi(v.state, v.subject, v.level)) throw forbidden();
        const b = request.body;
        const projectId = v.row.projectId;
        if (b.typeId !== undefined && b.typeId !== v.row.rfi?.typeId) {
          // Tip yalnızca taslakta değişir (iş akışı açıldıktan sonra sabit)
          if (v.state.status !== 'draft') throw conflict('The type can only be changed on a draft');
          const t = await db.rfiType.findUnique({ where: { id: b.typeId } });
          if (!t || t.projectId !== projectId || !t.active)
            throw badRequest('invalid_type', 'RFI type not found');
        }
        await assertRfiPeople(db, projectId, b);
        for (const w of b.watchers ?? [])
          await assertPrincipal(db, projectId, w.principalType, w.principalId);
        if (b.locationId) await assertLocation(db, projectId, b.locationId);
        const customFields = await loadRfiCustomFields(db, projectId);

        await db.$transaction(async (tx) => {
          await lockRecord(tx, v.row.id);
          const row = await loadRow(tx, v.row.id);
          const s = rfiState(row);
          if (!canEditRfi(s, v.subject, v.level))
            throw conflict('The RFI changed in the meantime; open it again');
          // Özel alanlar yeni tipe (tip de değişiyorsa) göre denetlenir
          const fieldsType = typeFields(
            b.typeId !== undefined
              ? (await tx.rfiType.findUniqueOrThrow({ where: { id: b.typeId } })).fields
              : row.rfi?.type.fields,
          );
          const custom = b.custom
            ? mergeCustomValues(customValues(row.rfi?.custom), b.custom, fieldsType, customFields)
                .values
            : undefined;
          // İnceleme sürerken inceleyen listesi değişirse yanıt bekleyenler de değişir (top yeniden hesaplanır)
          await writePeople(tx, row.id, b);
          const typeChange: Prisma.RfiUncheckedUpdateInput =
            b.typeId !== undefined
              ? {
                  typeId: b.typeId,
                  workflow: (await tx.rfiType.findUniqueOrThrow({ where: { id: b.typeId } }))
                    .workflow,
                }
              : {};
          await tx.rfi.update({
            where: { recordId: row.id },
            data: {
              ...typeChange,
              ...(b.question !== undefined && { question: b.question }),
              ...(b.suggestedAnswer !== undefined && { suggestedAnswer: b.suggestedAnswer }),
              ...(b.dueDate !== undefined && { dueDate: dateIn(b.dueDate) }),
              ...(b.locationId !== undefined && { locationId: b.locationId }),
              ...(b.locationDetail !== undefined && { locationDetail: b.locationDetail }),
              ...(b.costImpact !== undefined && { costImpact: b.costImpact }),
              ...(b.scheduleImpact !== undefined && { scheduleImpact: b.scheduleImpact }),
              ...(b.priority !== undefined && { priority: b.priority }),
              ...(b.discipline !== undefined && { discipline: b.discipline }),
              ...(b.category !== undefined && { category: b.category }),
              ...(b.externalId !== undefined && { externalId: b.externalId }),
              ...(custom !== undefined && { custom: custom as Prisma.InputJsonObject }),
            },
          });
          if (b.title !== undefined)
            await tx.record.update({ where: { id: row.id }, data: { title: b.title } });
          else await tx.record.update({ where: { id: row.id }, data: { updatedAt: new Date() } });
          const after = await loadRow(tx, row.id);
          // Gönderilmiş RFI'da yalnızca bu düzenlemeyle yeni boşalan zorunlu alan engellenir
          if (after.status !== 'draft') assertNoMissing(missingFor(after, customFields, row));
          await syncBallInCourt(tx, row.id, rfiState(after));
          const fields = Object.keys(b);
          await tx.recordActivity.create({
            data: { recordId: row.id, actorId: actor.id, kind: 'rfi_fields', data: { fields } },
          });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'rfi.update',
            entityType: 'record',
            entityId: row.id,
            data: { fields },
          });
        });
        const after = await loadVisibleRfi(db, actor, v.row.id);
        const [rfi] = await toRfis(db, [after.row], after);
        if (!rfi) throw notFound('RFI');
        return rfi;
      },
    );

    r.post(
      '/rfis/:id/transitions',
      {
        schema: {
          params: idParams,
          body: rfiTransitionRequestSchema,
          response: { 200: rfiSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const v = await loadVisibleRfi(db, actor, request.params.id);
        const b = request.body;
        const find = (s: RfiState) =>
          rfiTransitions(s, v.subject, v.level, v.settings).find(
            (t) => t.action === b.action && (t.target ?? undefined) === (b.target ?? undefined),
          );
        if (!find(v.state)) throw forbidden();
        const emailIds = await db.$transaction(async (tx) => {
          // Aynı anda iki geçiş: ikincisi güncel durumda yeniden denetlenir (2.12 deseni)
          await lockRecord(tx, v.row.id);
          const row = await loadRow(tx, v.row.id);
          const s = rfiState(row);
          const t = find(s);
          if (!t) throw conflict('The RFI changed in the meantime; open it again');
          const rfi = row.rfi;
          if (!rfi) throw notFound('RFI');
          const now = new Date();
          const data: Prisma.RfiUpdateInput = { holder: t.toHolder };
          const recordData: Prisma.RecordUpdateInput = { status: t.to };

          switch (t.action) {
            case 'submit': {
              if (!s.managerId)
                throw badRequest('manager_required', 'Choose an RFI manager to submit');
              assertNoMissing(missingFor(row, await loadRfiCustomFields(tx, row.projectId)));
              const d = typeDefaults(
                (await tx.rfiType.findUnique({ where: { id: rfi.typeId } }))?.defaults,
              );
              if (!rfi.dueDate && d.dueDays !== null) data.dueDate = dueFrom(d.dueDays);
              if (!row.publishedAt) recordData.publishedAt = now;
              break;
            }
            case 'open':
            case 'forward':
              if (t.toHolder === 'reviewers' && s.reviewers.length === 0)
                throw badRequest(
                  'reviewers_required',
                  'Choose at least one reviewer to open the review',
                );
              if (t.toHolder === 'coordinator' && !s.coordinatorId)
                throw badRequest('coordinator_required', 'Choose a coordinator');
              if (t.action === 'open' && !rfi.submittedAt) data.submittedAt = now;
              break;
            case 'answer': {
              // Koordinatör yanıtı resmi yanıt olur
              const text = b.officialResponse?.trim();
              if (!text) throw badRequest('response_required', 'Write the response');
              await tx.rfiResponse.upsert({
                where: { recordId_authorId: { recordId: row.id, authorId: actor.id } },
                create: { recordId: row.id, authorId: actor.id, kind: 'coordinator', body: text },
                update: { body: text, kind: 'coordinator' },
              });
              Object.assign(data, {
                officialResponse: text,
                officialResponseAt: now,
                officialById: actor.id,
              });
              break;
            }
            case 'close': {
              const official = await officialResponseFor(
                tx,
                row.id,
                s.status,
                rfi.officialResponse,
                b,
                v.settings.editOfficialResponse,
              );
              Object.assign(data, {
                officialResponse: official,
                officialResponseAt: now,
                officialById: actor.id,
                closedAt: now,
                reopenTo: { status: s.status, holder: s.holder } as Prisma.InputJsonObject,
              });
              break;
            }
            case 'reopen':
              data.closedAt = null;
              data.reopenTo = Prisma.DbNull;
              break;
            case 'return':
            case 'void':
              break;
          }
          await tx.rfi.update({ where: { recordId: row.id }, data });
          await tx.record.update({ where: { id: row.id }, data: recordData });
          if (b.comment?.trim())
            await tx.recordComment.create({
              data: { recordId: row.id, authorId: actor.id, body: b.comment.trim() },
            });
          await tx.recordActivity.create({
            data: {
              recordId: row.id,
              actorId: actor.id,
              kind: 'rfi_status',
              data: { action: t.action, from: s.status, to: t.to, holder: t.toHolder },
            },
          });
          await syncBallInCourt(tx, row.id, rfiState(await loadRow(tx, row.id)));
          await audit(tx, {
            projectId: row.projectId,
            actorId: actor.id,
            action: 'rfi.transition',
            entityType: 'record',
            entityId: row.id,
            data: { action: t.action, from: s.status, to: t.to },
          });
          return notifyRecord(tx, {
            recordId: row.id,
            kind: t.action === 'submit' && !row.publishedAt ? 'record.published' : 'record.updated',
            actorId: actor.id,
            data: { action: t.action, status: t.to },
          });
        });
        await queueEmails(jobs, request.log, emailIds);
        const after = await loadVisibleRfi(db, actor, v.row.id).catch(() => null);
        // Geçişten sonra artık göremiyorsa (ör. taslağa döndü) 404 yerine son halini oluşturucu olarak ver
        const target = after ?? { ...v, row: await loadRow(db, v.row.id) };
        const [rfi] = await toRfis(db, [target.row], target);
        if (!rfi) throw notFound('RFI');
        return rfi;
      },
    );

    // Yanıt: zorunlu inceleyen top kendisindeyken, isteğe bağlı inceleyen açıkken. Son zorunlu yanıt
    // RFI'yı cevaplandıya geçirir (varsayılan akışta yöneticiye, koordinatörlüde koordinatöre).
    r.put(
      '/rfis/:id/response',
      {
        schema: { params: idParams, body: rfiResponseRequestSchema, response: { 200: rfiSchema } },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const v = await loadVisibleRfi(db, actor, request.params.id);
        if (!canRespondRfi(v.state, v.subject)) throw forbidden();
        const emailIds = await db.$transaction(async (tx) => {
          await lockRecord(tx, v.row.id);
          const row = await loadRow(tx, v.row.id);
          const s = rfiState(row);
          if (!canRespondRfi(s, v.subject))
            throw conflict('The RFI changed in the meantime; open it again');
          const kind = s.reviewers.includes(actor.id) ? 'reviewer' : 'optional_reviewer';
          await tx.rfiResponse.upsert({
            where: { recordId_authorId: { recordId: row.id, authorId: actor.id } },
            create: { recordId: row.id, authorId: actor.id, kind, body: request.body.body },
            update: { body: request.body.body },
          });
          await tx.recordActivity.create({
            data: { recordId: row.id, actorId: actor.id, kind: 'rfi_response', data: { kind } },
          });
          const ids = await advanceIfAnswered(tx, row.id, actor.id);
          await tx.record.update({ where: { id: row.id }, data: { updatedAt: new Date() } });
          await audit(tx, {
            projectId: row.projectId,
            actorId: actor.id,
            action: 'rfi.respond',
            entityType: 'record',
            entityId: row.id,
            data: { kind },
          });
          return ids;
        });
        await queueEmails(jobs, request.log, emailIds);
        const after = await loadVisibleRfi(db, actor, v.row.id);
        const [rfi] = await toRfis(db, [after.row], after);
        if (!rfi) throw notFound('RFI');
        return rfi;
      },
    );

    r.post(
      '/rfis/:id/reviewers/:userId/skip',
      {
        schema: {
          params: z.object({ id: z.uuid(), userId: z.uuid() }),
          response: { 200: rfiSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const v = await loadVisibleRfi(db, actor, request.params.id);
        if (!rfiRoles(v.state, v.subject, v.level).has('manager')) throw forbidden();
        const { userId } = request.params;
        const emailIds = await db.$transaction(async (tx) => {
          await lockRecord(tx, v.row.id);
          const row = await loadRow(tx, v.row.id);
          const s = rfiState(row);
          if (
            s.status !== 'in_review' ||
            s.holder !== 'reviewers' ||
            !pendingReviewers(s).includes(userId)
          )
            throw conflict('This reviewer cannot be skipped now');
          await tx.rfi.update({
            where: { recordId: row.id },
            data: { skipped: [...s.skipped, userId] },
          });
          await tx.recordActivity.create({
            data: {
              recordId: row.id,
              actorId: actor.id,
              kind: 'rfi_skip',
              data: { reviewerId: userId },
            },
          });
          await audit(tx, {
            projectId: row.projectId,
            actorId: actor.id,
            action: 'rfi.skip',
            entityType: 'record',
            entityId: row.id,
            data: { reviewerId: userId },
          });
          return advanceIfAnswered(tx, row.id, actor.id);
        });
        await queueEmails(jobs, request.log, emailIds);
        const after = await loadVisibleRfi(db, actor, v.row.id);
        const [rfi] = await toRfis(db, [after.row], after);
        if (!rfi) throw notFound('RFI');
        return rfi;
      },
    );

    r.post(
      '/rfis/:id/comments',
      {
        schema: {
          params: idParams,
          body: createCommentSchema,
          response: { 201: z.object({ id: z.uuid() }) },
        },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const v = await loadVisibleRfi(db, actor, request.params.id);
        if (v.state.deleted || v.state.status === 'void')
          throw conflict('A void RFI cannot be commented on');
        const { body } = request.body;
        const { id, emailIds } = await db.$transaction(async (tx) => {
          const c = await tx.recordComment.create({
            data: { recordId: v.row.id, authorId: actor.id, body },
          });
          await tx.record.update({ where: { id: v.row.id }, data: { updatedAt: new Date() } });
          await audit(tx, {
            projectId: v.row.projectId,
            actorId: actor.id,
            action: 'rfi.comment',
            entityType: 'record',
            entityId: v.row.id,
            data: { commentId: c.id },
          });
          const emailIds = await notifyRecord(tx, {
            recordId: v.row.id,
            kind: 'record.comment',
            actorId: actor.id,
            data: { excerpt: body.slice(0, 200) },
          });
          return { id: c.id, emailIds };
        });
        await queueEmails(jobs, request.log, emailIds);
        return reply.code(201).send({ id });
      },
    );

    /** Yanıt bekleyen zorunlu inceleyen kalmadıysa RFI'yı cevaplandıya geçirir */
    // --- Özel alanlar (3.1e): proje düzeyi; silinmez, pasife alınır ---

    const fieldConflict = (name: string | undefined) =>
      conflict(
        name
          ? `A field named "${name}" already exists`
          : 'A field with the same name already exists',
      );

    r.post(
      '/projects/:projectId/rfi-custom-fields',
      {
        schema: {
          params: projectParams,
          body: createCustomFieldSchema,
          response: { 201: customFieldSchema },
        },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        await requireRfiAdmin(actor, projectId);
        const { name, kind, options } = request.body;
        const field = await db.$transaction(async (tx) => {
          if ((await tx.rfiCustomField.count({ where: { projectId } })) >= 200)
            throw badRequest('too_many_fields', 'At most 200 custom fields');
          const f = await tx.rfiCustomField
            .create({
              data: {
                projectId,
                name,
                nameSearch: searchKey(name),
                kind,
                options: isListKind(kind) ? options : [],
              },
            })
            .catch(() => {
              throw fieldConflict(name);
            });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'rfi_field.create',
            entityType: 'rfi_custom_field',
            entityId: f.id,
            data: { name, kind },
          });
          return f;
        });
        return reply.code(201).send(customFieldSchema.parse(field));
      },
    );

    r.patch(
      '/rfi-custom-fields/:id',
      {
        schema: {
          params: idParams,
          body: updateCustomFieldSchema,
          response: { 200: customFieldSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const field = await db.rfiCustomField.findUnique({ where: { id: request.params.id } });
        if (!field) throw notFound('Field');
        await requireRfiAdmin(actor, field.projectId).catch((err: unknown) => {
          throw err instanceof HttpError && err.statusCode === 404 ? notFound('Field') : err;
        });
        const { name, options, active } = request.body;
        if (options !== undefined) {
          if (!isListKind(field.kind as CustomFieldKind))
            throw badRequest('invalid_options', 'Only a list field has options');
          if (!options.length)
            throw badRequest('invalid_options', 'A list field needs at least one option');
        }
        const updated = await db.$transaction(async (tx) => {
          const f = await tx.rfiCustomField
            .update({
              where: { id: field.id },
              data: {
                ...(name !== undefined && { name, nameSearch: searchKey(name) }),
                ...(options !== undefined && { options }),
                ...(active !== undefined && { active }),
              },
            })
            .catch(() => {
              throw fieldConflict(name);
            });
          await audit(tx, {
            projectId: field.projectId,
            actorId: actor.id,
            action: 'rfi_field.update',
            entityType: 'rfi_custom_field',
            entityId: field.id,
            data: { fields: Object.keys(request.body) },
          });
          return f;
        });
        return customFieldSchema.parse(updated);
      },
    );

    // --- Dosya referansları (3.1c) ---

    r.post(
      '/rfis/:id/references',
      {
        schema: {
          params: idParams,
          body: addRfiReferenceSchema,
          response: { 201: z.object({ id: z.uuid() }) },
        },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const v = await loadVisibleRfi(db, actor, request.params.id);
        if (!canAttachRfi(v.state, v.subject, v.level)) throw forbidden();
        const { documentId } = request.body;
        // Görmediği dosyanın varlığı söylenmez (2.12): yok ya da görünmüyor → 404
        const visible = await documentVisibility(db, v.row.projectId, v.subject, [documentId]);
        if (!visible(documentId)) throw notFound('File');
        const id = await db.$transaction(async (tx) => {
          const dup = await tx.recordReference.findUnique({
            where: { recordId_documentId: { recordId: v.row.id, documentId } },
          });
          if (dup) throw conflict('The file is already linked to this RFI');
          const ref = await tx.recordReference.create({
            data: { recordId: v.row.id, documentId, createdById: actor.id },
          });
          await tx.recordActivity.create({
            data: {
              recordId: v.row.id,
              actorId: actor.id,
              kind: 'reference',
              data: { documentId },
            },
          });
          await audit(tx, {
            projectId: v.row.projectId,
            actorId: actor.id,
            action: 'rfi.reference',
            entityType: 'record',
            entityId: v.row.id,
            data: { documentId },
          });
          return ref.id;
        });
        return reply.code(201).send({ id });
      },
    );

    r.delete(
      '/rfis/:id/references/:refId',
      { schema: { params: idParams.extend({ refId: z.uuid() }) } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const v = await loadVisibleRfi(db, actor, request.params.id);
        const ref = await db.recordReference.findUnique({ where: { id: request.params.refId } });
        if (!ref || ref.recordId !== v.row.id) throw notFound('Reference');
        const visible = await documentVisibility(db, v.row.projectId, v.subject, [ref.documentId]);
        if (!visible(ref.documentId)) throw notFound('Reference');
        const own = ref.createdById === actor.id && canAttachRfi(v.state, v.subject, v.level);
        const manager =
          rfiRoles(v.state, v.subject, v.level).has('manager') &&
          v.state.status !== 'closed' &&
          v.state.status !== 'void';
        if (!own && !manager) throw forbidden();
        await db.$transaction(async (tx) => {
          await tx.recordReference.delete({ where: { id: ref.id } });
          await tx.recordActivity.create({
            data: {
              recordId: v.row.id,
              actorId: actor.id,
              kind: 'reference.remove',
              data: { documentId: ref.documentId },
            },
          });
          await audit(tx, {
            projectId: v.row.projectId,
            actorId: actor.id,
            action: 'rfi.unreference',
            entityType: 'record',
            entityId: v.row.id,
            data: { documentId: ref.documentId },
          });
        });
        return reply.code(204).send();
      },
    );

    async function advanceIfAnswered(tx: Tx, recordId: string, actorId: string): Promise<string[]> {
      const row = await loadRow(tx, recordId);
      const s = rfiState(row);
      if (
        s.status === 'in_review' &&
        s.holder === 'reviewers' &&
        pendingReviewers(s).length === 0
      ) {
        const t = RFI_TRANSITIONS[s.workflow].find(
          (x) => x.action === 'answer' && x.by === 'reviewer',
        );
        if (t) {
          await tx.rfi.update({ where: { recordId }, data: { holder: t.toHolder } });
          await tx.record.update({ where: { id: recordId }, data: { status: t.to } });
          await tx.recordActivity.create({
            data: {
              recordId,
              actorId,
              kind: 'rfi_status',
              data: { action: 'answer', from: s.status, to: t.to, holder: t.toHolder },
            },
          });
          await syncBallInCourt(tx, recordId, rfiState(await loadRow(tx, recordId)));
          return notifyRecord(tx, {
            recordId,
            kind: 'record.updated',
            actorId,
            data: { action: 'answer', status: t.to },
          });
        }
      }
      await syncBallInCourt(tx, recordId, s);
      return [];
    }
  };
}

/** Termin: gönderimden itibaren takvim günü (iş günü takvimi yok, ADR 0030) */
function dueFrom(days: number | null): Date | null {
  if (days === null) return null;
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

async function lockRecord(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT 1 FROM records WHERE id = ${id}::uuid FOR UPDATE`;
}

async function assertLocation(db: PrismaClient, projectId: string, id: string) {
  const loc = await db.location.findUnique({ where: { id } });
  if (!loc || loc.projectId !== projectId)
    throw badRequest('invalid_location', 'Location not found');
}

/**
 * Kapanışta resmi yanıt: erken kapatmada (gönderim bekliyor) yöneticinin yazdığı metin zorunlu;
 * cevaplandıdan kapatmada seçilen yanıtların metni ya da (ayar açıksa) düzenlenen metin; seçim ve
 * metin yoksa var olan (koordinatörün) resmi yanıtı.
 */
async function officialResponseFor(
  tx: Tx,
  recordId: string,
  from: RfiStatus,
  existing: string | null,
  b: { officialResponse?: string | undefined; responseIds?: string[] | undefined },
  editAllowed: boolean,
): Promise<string> {
  const text = b.officialResponse?.trim();
  if (from === 'submitted') {
    if (!text) throw badRequest('response_required', 'Write the official response to close early');
    return text;
  }
  if (text) {
    if (!editAllowed)
      throw new HttpError(
        403,
        'forbidden',
        'The official response cannot be edited; choose from the responses (setting off)',
      );
    return text;
  }
  if (b.responseIds?.length) {
    const picked = await tx.rfiResponse.findMany({
      where: { recordId, id: { in: b.responseIds } },
      orderBy: { createdAt: 'asc' },
    });
    if (picked.length !== new Set(b.responseIds).size)
      throw badRequest('invalid_response', 'The selected response was not found');
    return picked.map((p) => p.body).join('\n\n');
  }
  if (existing) return existing;
  throw badRequest('response_required', 'Choose at least one response for the official response');
}

/** Etkinlikteki dosya kimliğine, görebilene adını ekler; göremeyene kimlik de gösterilmez */
function withDocumentName(data: Record<string, unknown>, names: Map<string, string>) {
  if (typeof data.documentId !== 'string') return data;
  const { documentId, ...rest } = data;
  const name = names.get(documentId);
  return name ? { ...rest, documentId, name } : rest;
}
