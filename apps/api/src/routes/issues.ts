import {
  issueListQuerySchema,
  canAssignTo,
  canChangeIssueStatus,
  canRecord,
  canViewRecord,
  contentTypeFor,
  createCommentSchema,
  createIssueSchema,
  deleteIssueSchema,
  bulkIssueResultSchema,
  bulkIssueSchema,
  downloadUrlSchema,
  fileIssuesSchema,
  issueCategorySchema,
  issueDetailSchema,
  issueListSchema,
  issueSchema,
  issueTypeNameSchema,
  missingRequiredFields,
  requiredFieldsMessage,
  MAX_ATTACHMENT_BYTES,
  partCountFor,
  partSizeFor,
  searchKey,
  sortByName,
  startUploadSchema,
  toolAtLeast,
  updateIssueSchema,
  updateIssueTypeSchema,
  uploadSessionSchema,
  type Attachment,
  type IssueFieldValues,
  type IssueStatus,
  type PrincipalRef,
  LOCATION_PATH_SEPARATOR,
  locationPath,
} from '@cde/shared';
import { randomUUID } from 'node:crypto';
import { attachmentAccess, requireAttachmentTarget } from '../records/attachments.js';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '@cde/db';
import { getActor, requireDocumentAccess, type Actor } from '../access/access.js';
import { audit } from '../access/audit.js';
import { assertPrincipal, displayName } from '../access/principals.js';
import { forbidden, HttpError, notFound } from '../http/errors.js';
import type { JobQueue } from '../infra/jobs.js';
import { PRESIGN_TTL_SECONDS, type FileStorage } from '../infra/storage.js';
import {
  ensureIssueTypes,
  filterPlacementActivity,
  issueAccess,
  issueInclude,
  issueState,
  loadVisibleIssue,
  requireIssueAdmin as requireAdmin,
  resolvePlacement,
  toIssues,
  typeVisibleTo,
  type IssueAccess,
  type IssueRow,
} from '../issues/service.js';
import {
  activeStatuses,
  assertRootCause,
  customValues,
  loadCustomFields,
  mergeCustomValues,
  typeFields,
} from '../issues/config.js';
import { createRecord, notifyRecord, queueEmails, withRecordRetry } from '../records/service.js';
import { assertLinkableMarkups, linkMarkups } from '../markups/service.js';
import { listIssues } from '../issues/list.js';
import type { UserStore } from './me.js';
import { loadLocations } from './locations.js';

type Tx = Prisma.TransactionClient;

export interface IssueDeps {
  db: PrismaClient;
  users: UserStore;
  storage: FileStorage;
  jobs: JobQueue;
}

const projectParams = z.object({ projectId: z.uuid() });
const idParams = z.object({ id: z.uuid() });
const badRequest = (code: string, message: string) => new HttpError(400, code, message);
const dateIn = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00Z`) : null);
const key = (p: PrincipalRef) => `${p.principalType}:${p.principalId}`;
/** Doğrulanmış yerleşimin tabloya yazılan alanları */
const placementRow = (p: Awaited<ReturnType<typeof resolvePlacement>>) => ({
  documentId: p.documentId,
  versionId: p.versionId,
  kind: p.kind,
  page: p.page,
  x: p.x,
  y: p.y,
  ...(p.data && { data: p.data }),
});
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

/** Hedef var mı ve bu seviye ona atayabilir/izleyici ekleyebilir mi (Forma: kendi şirketi kuralı) */
export async function assertAssignable(
  tx: Tx,
  projectId: string,
  access: IssueAccess,
  target: PrincipalRef,
) {
  await assertPrincipal(tx, projectId, target.principalType, target.principalId);
  const companyId =
    target.principalType === 'member'
      ? ((
          await tx.projectMember.findUnique({
            where: { projectId_userId: { projectId, userId: target.principalId } },
            select: { companyId: true },
          })
        )?.companyId ?? null)
      : null;
  if (!canAssignTo(access.level, access.subject, { ...target, companyId })) {
    throw new HttpError(
      403,
      'forbidden',
      'You do not have permission to assign to this person, role or company',
    );
  }
}

/** İzleyici listesi; kişi atanan otomatik izleyici olur (Forma) */
function participantRows(assignee: PrincipalRef | null, watchers: PrincipalRef[]) {
  const all = new Map<string, PrincipalRef>(watchers.map((w) => [key(w), w]));
  if (assignee?.principalType === 'member') all.set(key(assignee), assignee);
  return [
    ...(assignee ? [{ kind: 'assignee' as const, ...assignee }] : []),
    ...[...all.values()].map((w) => ({ kind: 'watcher' as const, ...w })),
  ];
}

async function issueById(db: PrismaClient | Tx, id: string, access: IssueAccess) {
  const row = await db.record.findUniqueOrThrow({ where: { id }, include: issueInclude });
  const [issue] = await toIssues(db, [row], access);
  if (!issue) throw new Error('Could not map the Issue');
  return issue;
}

export function toAttachment(a: {
  id: string;
  name: string;
  sizeBytes: bigint;
  contentType: string;
  createdAt: Date;
  createdBy: { id: string; name: string | null; username: string };
}): Attachment {
  return {
    id: a.id,
    name: a.name,
    sizeBytes: Number(a.sizeBytes),
    contentType: a.contentType,
    createdAt: a.createdAt.toISOString(),
    createdBy: { id: a.createdBy.id, name: displayName(a.createdBy) },
  };
}

export async function createAttachmentFromUpload(
  tx: Tx,
  upload: {
    id: string;
    recordId: string;
    storageKey: string;
    fileName: string;
    sizeBytes: bigint;
    contentType: string;
  },
  projectId: string,
  actor: Actor,
): Promise<Attachment> {
  const a = await tx.recordAttachment.create({
    data: {
      recordId: upload.recordId,
      storageKey: upload.storageKey,
      name: upload.fileName,
      sizeBytes: upload.sizeBytes,
      contentType: upload.contentType,
      createdById: actor.id,
    },
    include: { createdBy: { select: { id: true, name: true, username: true } } },
  });
  await tx.upload.update({
    where: { id: upload.id },
    data: { status: 'completed', finishedAt: new Date(), attachmentId: a.id },
  });
  await tx.recordActivity.create({
    data: {
      recordId: upload.recordId,
      actorId: actor.id,
      kind: 'attachment',
      data: { name: a.name },
    },
  });
  await audit(tx, {
    projectId,
    actorId: actor.id,
    action: 'attachment.create',
    entityType: 'attachment',
    entityId: a.id,
    data: { recordId: upload.recordId, name: a.name, sizeBytes: Number(a.sizeBytes) },
  });
  return toAttachment(a);
}

export function issueRoutes({ db, users, storage, jobs }: IssueDeps) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    // --- Kategori ve tipler ---

    /** Kategori/tip listesi; `visible` verilirse yalnızca görünen tipler (2.12 bulgu 8) */
    const loadTypes = async (projectId: string, visible: ReadonlySet<string> | null = null) => {
      const cats = await db.issueCategory.findMany({
        where: { projectId },
        include: { types: true },
      });
      const shown = cats
        .map((c) => ({ ...c, types: c.types.filter((t) => !visible || visible.has(t.id)) }))
        .filter((c) => !visible || c.types.length > 0);
      return sortByName(shown).map((c) => ({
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
      }));
    };

    r.get(
      '/projects/:projectId/issue-types',
      { schema: { params: projectParams, response: { 200: z.array(issueCategorySchema) } } },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const access = await issueAccess(db, actor, projectId);
        if (access.level === 'none') throw forbidden();
        await ensureIssueTypes(db, projectId);
        return loadTypes(projectId, access.level === 'admin' ? null : access.visibleTypes);
      },
    );

    const requireIssueAdmin = (actor: Actor, projectId: string) =>
      requireAdmin(db, actor, projectId);

    r.post(
      '/projects/:projectId/issue-categories',
      {
        schema: {
          params: projectParams,
          body: z.object({ name: issueTypeNameSchema }),
          response: { 201: z.array(issueCategorySchema) },
        },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        await requireIssueAdmin(actor, projectId);
        const { name } = request.body;
        await ensureIssueTypes(db, projectId);
        await db.$transaction(async (tx) => {
          const c = await tx.issueCategory
            .create({ data: { projectId, name, nameSearch: searchKey(name) } })
            .catch(() => {
              throw new HttpError(409, 'conflict', `A category named "${name}" already exists`);
            });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'issue.category.create',
            entityType: 'issue_category',
            entityId: c.id,
            data: { name },
          });
        });
        return reply.code(201).send(await loadTypes(projectId));
      },
    );

    r.post(
      '/issue-categories/:id/types',
      {
        schema: {
          params: idParams,
          body: z.object({ name: issueTypeNameSchema }),
          response: { 201: z.array(issueCategorySchema) },
        },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const cat = await db.issueCategory.findUnique({ where: { id: request.params.id } });
        if (!cat) throw notFound('Category');
        await requireIssueAdmin(actor, cat.projectId);
        const { name } = request.body;
        await db.$transaction(async (tx) => {
          const t = await tx.issueType
            .create({ data: { categoryId: cat.id, name, nameSearch: searchKey(name) } })
            .catch(() => {
              throw new HttpError(409, 'conflict', `A type named "${name}" already exists`);
            });
          await audit(tx, {
            projectId: cat.projectId,
            actorId: actor.id,
            action: 'issue.type.create',
            entityType: 'issue_type',
            entityId: t.id,
            data: { name, categoryId: cat.id },
          });
        });
        return reply.code(201).send(await loadTypes(cat.projectId));
      },
    );

    for (const kind of ['category', 'type'] as const) {
      r.patch(
        kind === 'category' ? '/issue-categories/:id' : '/issue-types/:id',
        {
          schema: {
            params: idParams,
            body: updateIssueTypeSchema,
            response: { 200: z.array(issueCategorySchema) },
          },
        },
        async (request) => {
          const actor = await getActor(request, users);
          const { id } = request.params;
          const projectId =
            kind === 'category'
              ? (await db.issueCategory.findUnique({ where: { id } }))?.projectId
              : (
                  await db.issueType.findUnique({
                    where: { id },
                    include: { category: { select: { projectId: true } } },
                  })
                )?.category.projectId;
          if (!projectId) throw notFound(kind === 'category' ? 'Category' : 'Type');
          await requireIssueAdmin(actor, projectId);
          const { name, active, fields } = request.body;
          if (fields) {
            if (kind === 'category')
              throw badRequest('invalid_fields', 'Fields are managed per type');
            // Tipe eklenen özel alanlar bu projenin olmalı
            const own = await db.issueCustomField.count({
              where: { projectId, id: { in: fields.custom } },
            });
            if (own !== new Set(fields.custom).size)
              throw badRequest('invalid_field', 'Custom field not found');
          }
          const data = {
            ...(name !== undefined && { name, nameSearch: searchKey(name) }),
            ...(active !== undefined && { active }),
          };
          await db.$transaction(async (tx) => {
            const update =
              kind === 'category'
                ? tx.issueCategory.update({ where: { id }, data })
                : tx.issueType.update({
                    where: { id },
                    data: {
                      ...data,
                      ...(fields && { fields: { ...fields, custom: [...new Set(fields.custom)] } }),
                    },
                  });
            await update.catch(() => {
              throw new HttpError(409, 'conflict', `The name "${name}" is already in use`);
            });
            await audit(tx, {
              projectId,
              actorId: actor.id,
              action: `issue.${kind}.update`,
              entityType: `issue_${kind}`,
              entityId: id,
              data: request.body,
            });
          });
          return loadTypes(projectId);
        },
      );
    }

    // --- Issue'lar ---

    r.post(
      '/projects/:projectId/issues',
      {
        schema: { params: projectParams, body: createIssueSchema, response: { 201: issueSchema } },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const access = await issueAccess(db, actor, projectId);
        if (!toolAtLeast('issues', access.level, 'company')) throw forbidden();
        const b = request.body;
        await ensureIssueTypes(db, projectId);
        const type = await db.issueType.findUnique({
          where: { id: b.typeId },
          include: { category: true },
        });
        // Görmediği tip yokmuş gibi (2.6b)
        if (!type || type.category.projectId !== projectId || !typeVisibleTo(access, type.id))
          throw badRequest('invalid_type', 'Issue type not found');
        if (!type.active || !type.category.active)
          throw badRequest('inactive_type', 'This type is inactive; new Issues cannot be created');
        const [active, customFields] = await Promise.all([
          activeStatuses(db, projectId),
          loadCustomFields(db, projectId),
        ]);
        if (!b.draft && !active.includes(b.status))
          throw badRequest('inactive_status', 'This status is not used in the project');
        if (b.rootCauseId) await assertRootCause(db, projectId, b.rootCauseId);
        if (b.locationId) await assertLocation(db, projectId, b.locationId);
        const fields = typeFields(type.fields);
        const custom = mergeCustomValues({}, b.custom, fields, customFields).values;
        if (!b.draft) {
          const missing = missingRequiredFields(
            fields,
            {
              description: b.description ?? null,
              assignee: b.assignee,
              watchers: b.watchers,
              priority: b.priority,
              startDate: b.startDate,
              dueDate: b.dueDate,
              location: b.locationId,
              locationDetail: b.locationDetail,
              rootCause: b.rootCauseId,
              custom,
            },
            customFields,
          );
          if (missing.length) throw badRequest('required_fields', requiredFieldsMessage(missing));
        }
        const placement = b.placement
          ? await resolvePlacement(db, actor, projectId, b.placement)
          : null;
        if (b.markupIds.length)
          await assertLinkableMarkups(
            db,
            actor,
            placement?.level ?? 'none',
            placement,
            b.markupIds,
          );

        const { id, emailIds } = await withRecordRetry(() =>
          db.$transaction(async (tx) => {
            for (const p of [...(b.assignee ? [b.assignee] : []), ...b.watchers])
              await assertAssignable(tx, projectId, access, p);
            const record = await createRecord(tx, {
              projectId,
              tool: 'issues',
              title: b.title,
              status: b.draft ? 'draft' : b.status,
              createdById: actor.id,
              published: !b.draft,
              participants: participantRows(b.assignee, b.watchers),
            });
            await tx.issue.create({
              data: {
                recordId: record.id,
                typeId: type.id,
                description: b.description || null,
                priority: b.priority,
                startDate: dateIn(b.startDate),
                dueDate: dateIn(b.dueDate),
                locationDetail: b.locationDetail || null,
                locationId: b.locationId,
                rootCauseId: b.rootCauseId,
                custom,
              },
            });
            if (placement) {
              const data = placementRow(placement);
              await tx.issuePlacement.create({ data: { recordId: record.id, ...data } });
            }
            await linkMarkups(tx, record.id, b.markupIds);
            await audit(tx, {
              projectId,
              actorId: actor.id,
              action: 'issue.create',
              entityType: 'record',
              entityId: record.id,
              data: {
                number: record.number,
                title: b.title,
                draft: b.draft,
                ...(b.markupIds.length && { markupIds: b.markupIds }),
              },
            });
            const emailIds = await notifyRecord(tx, {
              recordId: record.id,
              kind: b.assignee ? 'record.assigned' : 'record.created',
              actorId: actor.id,
            });
            return { id: record.id, emailIds };
          }),
        );
        await queueEmails(jobs, request.log, emailIds);
        return reply.code(201).send(await issueById(db, id, access));
      },
    );

    r.get(
      '/projects/:projectId/issues',
      {
        schema: {
          params: projectParams,
          querystring: issueListQuerySchema,
          response: { 200: issueListSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const access = await issueAccess(db, actor, projectId);
        const items = await listIssues(db, access, projectId, request.query, { scan: 2000 });
        return { items, myLevel: access.level };
      },
    );

    r.get(
      '/issues/:id',
      { schema: { params: idParams, response: { 200: issueDetailSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const v = await loadVisibleIssue(db, actor, request.params.id);
        const [issue] = await toIssues(db, [v.row], v);
        if (!issue) throw notFound('Issue');
        const user = { select: { id: true, name: true, username: true } } as const;
        const [attachments, activity, comments] = await Promise.all([
          db.recordAttachment.findMany({
            where: { recordId: v.row.id, deletedAt: null },
            include: { createdBy: user },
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
        ]);
        const feed = [
          ...activity.map((a) => ({
            id: `a${a.id}`,
            kind: a.kind,
            actor: { id: a.actor.id, name: displayName(a.actor) },
            createdAt: a.createdAt.toISOString(),
            data: (a.data ?? {}) as Record<string, unknown>,
          })),
          ...comments.map((c) => ({
            id: `c${c.id}`,
            kind: 'comment',
            actor: { id: c.author.id, name: displayName(c.author) },
            createdAt: c.createdAt.toISOString(),
            data: { body: c.body },
          })),
        ].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        return {
          issue,
          attachments: attachments.map(toAttachment),
          activity: await filterPlacementActivity(db, v.row.projectId, v.subject, feed),
        };
      },
    );

    r.patch(
      '/issues/:id',
      { schema: { params: idParams, body: updateIssueSchema, response: { 200: issueSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const v = await loadVisibleIssue(db, actor, request.params.id);
        const b = request.body;
        const issue = v.row.issue;
        if (!issue) throw notFound('Issue');
        if (v.state.deleted)
          throw new HttpError(
            409,
            'issue_deleted',
            'A deleted Issue cannot be edited; restore it first',
          );
        const from = v.row.status as IssueStatus;
        const statusChange = b.status !== undefined && b.status !== from;
        const otherFields = Object.keys(b).some((k) => k !== 'status');
        const projectId = v.row.projectId;
        const [active, customFields] = await Promise.all([
          activeStatuses(db, projectId),
          loadCustomFields(db, projectId),
        ]);
        if (
          statusChange &&
          !canChangeIssueStatus(v.level, v.state, v.subject, from, b.status as IssueStatus, active)
        )
          throw new HttpError(
            403,
            'forbidden',
            'You do not have permission for this status change',
          );
        if (otherFields && !canRecord(v.level, v.state, v.subject, 'edit')) throw forbidden();

        const newType =
          b.typeId !== undefined && b.typeId !== issue.typeId
            ? await db.issueType.findUnique({
                where: { id: b.typeId },
                include: { category: true },
              })
            : undefined;
        if (
          newType === null ||
          (newType && (newType.category.projectId !== projectId || !typeVisibleTo(v, newType.id)))
        )
          throw badRequest('invalid_type', 'Issue type not found');
        if (newType && (!newType.active || !newType.category.active))
          throw badRequest('inactive_type', 'This type is inactive');
        const rootCauseChanged = b.rootCauseId !== undefined && b.rootCauseId !== issue.rootCauseId;
        const newRootCause =
          rootCauseChanged && b.rootCauseId
            ? await assertRootCause(db, projectId, b.rootCauseId)
            : null;
        const locationChanged = b.locationId !== undefined && b.locationId !== issue.locationId;
        const newLocation =
          locationChanged && b.locationId
            ? await assertLocation(db, projectId, b.locationId)
            : null;

        // Özel alanlar ve zorunluluk: değişiklik yeni bir zorunlu alanı boşaltamaz; yayımlanırken
        // (taslaktan çıkarken) hepsi dolu olmalı. Yalnızca durum değiştiren atanan engellenmez.
        const oldFields = typeFields(issue.type.fields);
        const fields = newType ? typeFields(newType.fields) : oldFields;
        const merged = mergeCustomValues(
          customValues(issue.custom),
          b.custom ?? {},
          fields,
          customFields,
        );
        const before = fieldValues(v.row);
        const after: IssueFieldValues = {
          description: b.description === undefined ? before.description : b.description,
          assignee: b.assignee === undefined ? before.assignee : b.assignee,
          watchers: b.watchers ?? before.watchers,
          priority: b.priority === undefined ? before.priority : b.priority,
          startDate: b.startDate === undefined ? before.startDate : b.startDate,
          dueDate: b.dueDate === undefined ? before.dueDate : b.dueDate,
          location: b.locationId === undefined ? before.location : b.locationId,
          locationDetail: b.locationDetail === undefined ? before.locationDetail : b.locationDetail,
          rootCause: b.rootCauseId === undefined ? before.rootCause : b.rootCauseId,
          custom: merged.values,
        };
        const toStatus = (b.status ?? from) as IssueStatus;
        if (toStatus !== 'draft') {
          const was = new Set(
            from === 'draft' ? [] : missingRequiredFields(oldFields, before, customFields),
          );
          const missing = missingRequiredFields(fields, after, customFields).filter(
            (f) => !was.has(f),
          );
          if (missing.length) throw badRequest('required_fields', requiredFieldsMessage(missing));
        }

        const currentAssignee = v.row.participants.find((p) => p.kind === 'assignee');
        const assigneeChanged =
          b.assignee !== undefined &&
          (b.assignee ? key(b.assignee) : '') !==
            (currentAssignee ? key(currentAssignee as PrincipalRef) : '');

        // Yeni yerleşim: dosyayı görebilmeli (göremediği dosyaya pin koyamaz)
        const placement = b.placement
          ? await resolvePlacement(db, actor, v.row.projectId, b.placement)
          : b.placement;
        // Etkinliğe dosya kimliğiyle yazılır; okurken klasörü göremeyene ad gösterilmez (2.12 bulgu 3)
        const oldPlacement = v.row.placement
          ? {
              documentId: v.row.placement.documentId,
              label:
                `${v.row.placement.document.name} v${v.row.placement.version.number}` +
                (v.row.placement.kind === 'model' ? ' (model)' : ` s.${v.row.placement.page ?? 1}`),
            }
          : null;

        const { emailIds } = await db.$transaction(async (tx) => {
          const changes: { field: string; label?: string; from: unknown; to: unknown }[] = [];
          const note = (field: string, a: unknown, c: unknown) => {
            if (JSON.stringify(a ?? null) !== JSON.stringify(c ?? null))
              changes.push({ field, from: a ?? null, to: c ?? null });
          };
          if (newType) note('type', issue.type.name, newType.name);
          if (rootCauseChanged) note('rootCause', issue.rootCause?.name, newRootCause);
          if (locationChanged)
            note(
              'location',
              issue.locationId ? await locationLabel(tx, projectId, issue.locationId) : null,
              newLocation,
            );
          for (const c of merged.changes)
            changes.push({ field: 'custom', label: c.name, from: c.from, to: c.to });
          if (b.assignee) await assertAssignable(tx, v.row.projectId, v, b.assignee);
          const oldWatchers = v.row.participants.filter((p) => p.kind === 'watcher');
          if (b.watchers) {
            const before = new Set(oldWatchers.map((w) => key(w as PrincipalRef)));
            for (const w of b.watchers)
              if (!before.has(key(w))) await assertAssignable(tx, v.row.projectId, v, w);
          }
          note('title', v.row.title, b.title ?? v.row.title);
          note('status', from, b.status ?? from);
          note(
            'description',
            issue.description,
            b.description === undefined ? issue.description : b.description,
          );
          note('priority', issue.priority, b.priority === undefined ? issue.priority : b.priority);
          const d = (x: Date | null) => x?.toISOString().slice(0, 10) ?? null;
          note(
            'startDate',
            d(issue.startDate),
            b.startDate === undefined ? d(issue.startDate) : b.startDate,
          );
          note('dueDate', d(issue.dueDate), b.dueDate === undefined ? d(issue.dueDate) : b.dueDate);
          note(
            'locationDetail',
            issue.locationDetail,
            b.locationDetail === undefined ? issue.locationDetail : b.locationDetail,
          );
          if (assigneeChanged)
            note(
              'assignee',
              currentAssignee ? key(currentAssignee as PrincipalRef) : null,
              b.assignee ? key(b.assignee) : null,
            );

          const publishing = from === 'draft' && toStatus !== 'draft';
          const unpublishing = from !== 'draft' && toStatus === 'draft';
          await tx.record.update({
            where: { id: v.row.id },
            data: {
              ...(b.title !== undefined && { title: b.title }),
              ...(b.status !== undefined && { status: b.status }),
              ...(publishing && { publishedAt: new Date() }),
              ...(unpublishing && { publishedAt: null }),
            },
          });
          await tx.issue.update({
            where: { recordId: v.row.id },
            data: {
              ...(b.typeId !== undefined && { typeId: b.typeId }),
              ...(b.description !== undefined && { description: b.description || null }),
              ...(b.priority !== undefined && { priority: b.priority }),
              ...(b.startDate !== undefined && { startDate: dateIn(b.startDate) }),
              ...(b.dueDate !== undefined && { dueDate: dateIn(b.dueDate) }),
              ...(b.locationDetail !== undefined && { locationDetail: b.locationDetail || null }),
              ...(b.rootCauseId !== undefined && { rootCauseId: b.rootCauseId }),
              ...(b.locationId !== undefined && { locationId: b.locationId }),
              ...(merged.changes.length && { custom: merged.values }),
            },
          });
          if (placement !== undefined) {
            await tx.issuePlacement.deleteMany({ where: { recordId: v.row.id } });
            if (placement) {
              const data = placementRow(placement);
              await tx.issuePlacement.create({ data: { recordId: v.row.id, ...data } });
            }
            const old = v.row.placement;
            const moved =
              !old || !placement
                ? old !== placement
                : old.versionId !== placement.versionId ||
                  old.page !== placement.page ||
                  old.x !== placement.x ||
                  old.y !== placement.y ||
                  JSON.stringify(old.data ?? null) !== JSON.stringify(placement.data ?? null);
            if (moved)
              changes.push({
                field: 'placement',
                from: oldPlacement,
                to: placement
                  ? { documentId: placement.documentId, label: placement.summary }
                  : null,
              });
          }
          if (assigneeChanged || b.watchers) {
            const assignee =
              b.assignee !== undefined
                ? b.assignee
                : currentAssignee
                  ? (currentAssignee as unknown as PrincipalRef)
                  : null;
            const watchers = b.watchers ?? oldWatchers.map((w) => w as unknown as PrincipalRef);
            await tx.recordParticipant.deleteMany({ where: { recordId: v.row.id } });
            await tx.recordParticipant.createMany({
              data: participantRows(assignee, watchers).map((p) => ({
                recordId: v.row.id,
                kind: p.kind,
                principalType: p.principalType,
                principalId: p.principalId,
              })),
            });
            if (b.watchers) {
              const before = new Set(oldWatchers.map((w) => key(w as PrincipalRef)));
              const after = new Set(b.watchers.map(key));
              if ([...before].sort().join() !== [...after].sort().join())
                changes.push({ field: 'watchers', from: [...before], to: [...after] });
            }
          }
          for (const c of changes)
            await tx.recordActivity.create({
              data: {
                recordId: v.row.id,
                actorId: actor.id,
                kind: publishing && c.field === 'status' ? 'published' : 'field',
                data: c as Prisma.InputJsonObject,
              },
            });
          await audit(tx, {
            projectId: v.row.projectId,
            actorId: actor.id,
            action: 'issue.update',
            entityType: 'record',
            entityId: v.row.id,
            data: { fields: changes.map((c) => c.field) },
          });
          if (changes.length === 0) return { emailIds: [] as string[] };
          const emailIds = await notifyRecord(tx, {
            recordId: v.row.id,
            kind: publishing
              ? 'record.published'
              : assigneeChanged
                ? 'record.assigned'
                : 'record.updated',
            actorId: actor.id,
            data: { fields: changes.map((c) => c.field) },
          });
          return { emailIds };
        });
        await queueEmails(jobs, request.log, emailIds);
        const fresh = await loadVisibleIssue(db, actor, v.row.id).catch(() => null);
        // Değişiklikten sonra artık göremiyorsa (ör. kendi atamasını kaldırdı) eski erişimle döner
        return issueById(db, v.row.id, fresh ?? v);
      },
    );

    // --- Silme ve geri yükleme (2.6b; toplu 2.6c) ---

    /** Tek Issue'yu siler; görmediğine 404, yetkisi yetmeyene 403, zaten silinmişe 409 */
    const deleteIssue = async (actor: Actor, id: string, reason: string | null) => {
      const v = await loadVisibleIssue(db, actor, id);
      if (v.state.deleted)
        throw new HttpError(409, 'issue_deleted', 'The Issue is already deleted');
      if (!canRecord(v.level, v.state, v.subject, 'delete')) throw forbidden();
      await db.$transaction(async (tx) => {
        const { count } = await tx.record.updateMany({
          where: { id: v.row.id, deletedAt: null },
          data: { deletedAt: new Date() },
        });
        if (!count) throw new HttpError(409, 'issue_deleted', 'The Issue is already deleted');
        await tx.recordActivity.create({
          data: {
            recordId: v.row.id,
            actorId: actor.id,
            kind: 'deleted',
            data: reason ? { reason } : {},
          },
        });
        await audit(tx, {
          projectId: v.row.projectId,
          actorId: actor.id,
          action: 'issue.delete',
          entityType: 'record',
          entityId: v.row.id,
          data: { number: v.row.number, ...(reason && { reason }) },
        });
      });
      return v;
    };

    const restoreIssue = async (actor: Actor, id: string) => {
      const v = await loadVisibleIssue(db, actor, id);
      if (!v.state.deleted) throw new HttpError(409, 'not_deleted', 'The Issue is not deleted');
      if (!canRecord(v.level, v.state, v.subject, 'restore')) throw forbidden();
      await db.$transaction(async (tx) => {
        const { count } = await tx.record.updateMany({
          where: { id: v.row.id, deletedAt: { not: null } },
          data: { deletedAt: null },
        });
        if (!count) throw new HttpError(409, 'not_deleted', 'The Issue is not deleted');
        await tx.recordActivity.create({
          data: { recordId: v.row.id, actorId: actor.id, kind: 'restored', data: {} },
        });
        await audit(tx, {
          projectId: v.row.projectId,
          actorId: actor.id,
          action: 'issue.restore',
          entityType: 'record',
          entityId: v.row.id,
          data: { number: v.row.number },
        });
      });
      return v;
    };

    r.post(
      '/issues/:id/delete',
      { schema: { params: idParams, body: deleteIssueSchema } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        await deleteIssue(actor, request.params.id, request.body.reason || null);
        return reply.code(204).send();
      },
    );

    r.post(
      '/issues/:id/restore',
      { schema: { params: idParams, response: { 200: issueSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const v = await restoreIssue(actor, request.params.id);
        return issueById(db, v.row.id, v);
      },
    );

    /**
     * Toplu silme/geri yükleme (2.6c): her Issue ayrı denetlenir ve ayrı transaction'da işlenir;
     * yapılamayanlar nedeniyle döner (Forma da seçimdeki uygun olanları işler). Başka projenin
     * Issue'su "bulunamadı" sayılır.
     */
    for (const action of ['delete', 'restore'] as const) {
      r.post(
        `/projects/:projectId/issues/bulk-${action}`,
        {
          schema: {
            params: projectParams,
            body: bulkIssueSchema,
            response: { 200: bulkIssueResultSchema },
          },
        },
        async (request) => {
          const actor = await getActor(request, users);
          const { projectId } = request.params;
          await issueAccess(db, actor, projectId);
          const ids = [...new Set(request.body.ids)];
          const own = new Set(
            (
              await db.record.findMany({
                where: { id: { in: ids }, projectId, tool: 'issues' },
                select: { id: true },
              })
            ).map((r) => r.id),
          );
          const reason = request.body.reason || null;
          const done: string[] = [];
          const failed: { id: string; message: string }[] = [];
          for (const id of ids) {
            try {
              if (!own.has(id)) throw notFound('Issue');
              if (action === 'delete') await deleteIssue(actor, id, reason);
              else await restoreIssue(actor, id);
              done.push(id);
            } catch (err) {
              if (!(err instanceof HttpError)) throw err;
              failed.push({ id, message: err.message });
            }
          }
          return { done, failed };
        },
      );
    }

    r.post(
      '/issues/:id/comments',
      {
        schema: {
          params: idParams,
          body: createCommentSchema,
          response: { 201: z.object({ id: z.uuid() }) },
        },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const v = await loadVisibleIssue(db, actor, request.params.id);
        if (!canRecord(v.level, v.state, v.subject, 'comment')) throw forbidden();
        const { body } = request.body;
        const { commentId, emailIds } = await db.$transaction(async (tx) => {
          const c = await tx.recordComment.create({
            data: { recordId: v.row.id, authorId: actor.id, body },
          });
          await tx.record.update({ where: { id: v.row.id }, data: { updatedAt: new Date() } });
          await audit(tx, {
            projectId: v.row.projectId,
            actorId: actor.id,
            action: 'issue.comment',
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
          return { commentId: c.id, emailIds };
        });
        await queueEmails(jobs, request.log, emailIds);
        return reply.code(201).send({ id: commentId });
      },
    );

    // Görüntüleyicideki pinler: dosyanın (tüm sürümlerinin) görebildiğim Issue'ları
    r.get(
      '/versions/:id/issues',
      { schema: { params: idParams, response: { 200: fileIssuesSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const version = await db.version.findUnique({
          where: { id: request.params.id },
          include: {
            document: { select: { id: true, projectId: true, folderId: true, deletedAt: true } },
          },
        });
        if (!version || version.document.deletedAt) throw notFound('Version');
        await requireDocumentAccess(db, actor, version.document.folderId);
        const access = await issueAccess(db, actor, version.document.projectId);
        const rows = await db.record.findMany({
          where: {
            projectId: version.document.projectId,
            tool: 'issues',
            deletedAt: null,
            placement: { documentId: version.document.id },
          },
          include: issueInclude,
          orderBy: { number: 'desc' },
        });
        const visible = rows.filter((row) =>
          canViewRecord(access.level, issueState(row, access), access.subject),
        );
        return {
          items: await toIssues(db, visible, access),
          canCreate:
            toolAtLeast('issues', access.level, 'company') && access.visibleTypes?.size !== 0,
        };
      },
    );

    // --- Ekler ---

    for (const tool of ['issues', 'rfis'] as const)
      r.post(
        `/${tool}/:id/attachments/uploads`,
        {
          schema: {
            params: idParams,
            body: startUploadSchema.extend({
              sizeBytes: z
                .number()
                .int()
                .positive()
                .max(MAX_ATTACHMENT_BYTES, 'An attachment can be at most 200 MB'),
            }),
            response: { 201: uploadSessionSchema },
          },
        },
        async (request, reply) => {
          const actor = await getActor(request, users);
          const row = await requireAttachmentTarget(db, actor, request.params.id, tool);
          const { fileName, sizeBytes } = request.body;
          const contentType = contentTypeFor(fileName);
          const storageKey = `projects/${row.projectId}/records/${row.recordId}/${randomUUID()}/${fileName}`;
          const s3UploadId = await storage.createMultipart(storageKey, contentType);
          const partSize = partSizeFor(sizeBytes);
          const upload = await db.$transaction(async (tx) => {
            const u = await tx.upload.create({
              data: {
                recordId: row.recordId,
                fileName,
                sizeBytes: BigInt(sizeBytes),
                contentType,
                partSize,
                s3UploadId,
                storageKey,
                createdById: actor.id,
              },
            });
            await audit(tx, {
              projectId: row.projectId,
              actorId: actor.id,
              action: 'upload.start',
              entityType: 'upload',
              entityId: u.id,
              data: { recordId: row.recordId, fileName, sizeBytes },
            });
            return u;
          });
          return reply.code(201).send({
            uploadId: upload.id,
            partSize,
            partCount: partCountFor(sizeBytes),
            existingDocumentId: null,
          });
        },
      );

    /** Ek + görebildiği kayıt (Issue ya da RFI; göremiyorsa ek de yok: 404) */
    const loadAttachment = async (actor: Actor, id: string) => {
      const a = await db.recordAttachment.findUnique({ where: { id } });
      if (!a || a.deletedAt) throw notFound('Attachment');
      const access = await attachmentAccess(db, actor, a.recordId).catch(() => {
        throw notFound('Attachment');
      });
      return { a, access };
    };

    for (const mode of ['download', 'view-url'] as const) {
      r.get(
        `/attachments/:id/${mode}`,
        { schema: { params: idParams, response: { 200: downloadUrlSchema } } },
        async (request) => {
          const actor = await getActor(request, users);
          const { a, access } = await loadAttachment(actor, request.params.id);
          // Tarayıcıda yalnızca görseller gösterilir (önizleme); diğerleri indirilir
          if (mode === 'view-url' && !IMAGE_TYPES.has(a.contentType))
            throw new HttpError(
              403,
              'not_viewable',
              'This attachment cannot be viewed in the browser',
            );
          await db.$transaction((tx) =>
            audit(tx, {
              projectId: access.projectId,
              actorId: actor.id,
              action: mode === 'download' ? 'attachment.download' : 'attachment.view',
              entityType: 'attachment',
              entityId: a.id,
            }),
          );
          return {
            url:
              mode === 'download'
                ? await storage.presignDownload(a.storageKey, a.name)
                : await storage.presignView(a.storageKey, a.name),
            expiresInSeconds: PRESIGN_TTL_SECONDS,
          };
        },
      );
    }

    r.delete('/attachments/:id', { schema: { params: idParams } }, async (request, reply) => {
      const actor = await getActor(request, users);
      const { a, access } = await loadAttachment(actor, request.params.id);
      const own = a.createdById === actor.id && access.canAdd;
      if (!own && !access.canManage) throw forbidden();
      await db.$transaction(async (tx) => {
        await tx.recordAttachment.update({ where: { id: a.id }, data: { deletedAt: new Date() } });
        await tx.recordActivity.create({
          data: {
            recordId: a.recordId,
            actorId: actor.id,
            kind: 'attachment.remove',
            data: { name: a.name },
          },
        });
        await audit(tx, {
          projectId: access.projectId,
          actorId: actor.id,
          action: 'attachment.delete',
          entityType: 'attachment',
          entityId: a.id,
        });
      });
      return reply.code(204).send();
    });
  };
}

/** Konum yolu metni ("Bina > Kat"); bulunamazsa null */
async function locationLabel(
  db: PrismaClient | Prisma.TransactionClient,
  projectId: string,
  id: string,
) {
  const items = await loadLocations(db, projectId);
  const path = locationPath(id, items);
  return path.length ? path.join(LOCATION_PATH_SEPARATOR) : null;
}

/** Konum aynı projede olmalı; yol metnini döner */
async function assertLocation(
  db: PrismaClient | Prisma.TransactionClient,
  projectId: string,
  id: string,
) {
  const label = await locationLabel(db, projectId, id);
  if (!label) throw badRequest('invalid_location', 'Location not found');
  return label;
}

/** Zorunluluk denetimi için kaydın mevcut alan değerleri */
function fieldValues(row: IssueRow): IssueFieldValues {
  const issue = row.issue;
  const d = (x: Date | null | undefined) => x?.toISOString().slice(0, 10) ?? null;
  return {
    description: issue?.description ?? null,
    assignee: row.participants.find((p) => p.kind === 'assignee') ?? null,
    watchers: row.participants.filter((p) => p.kind === 'watcher'),
    priority: issue?.priority ?? null,
    startDate: d(issue?.startDate),
    dueDate: d(issue?.dueDate),
    location: issue?.locationId ?? null,
    locationDetail: issue?.locationDetail ?? null,
    rootCause: issue?.rootCauseId ?? null,
    custom: customValues(issue?.custom),
  };
}
