// BCF içe aktarma (dilim 2.7; Forma: Import Issues from BCF File). Görüntüleyicide, açık IFC
// sürümüne yapılır: önce önizleme, sonra görüntüleyicinin hesapladığı yerleşimlerle içe aktarma.
// Dosya JSON içinde base64 gelir (en çok 50 MB); belge yükleme akışı (ADR 0009) kullanılmaz — ADR 0018.
import {
  BCF_IMPORT_LIMIT,
  bcfImportRequestSchema,
  bcfImportResultSchema,
  bcfPreviewRequestSchema,
  bcfPreviewSchema,
  bcfPriorityToIssue,
  bcfStatusToIssue,
  canChangeIssueStatus,
  canRecord,
  canViewRecord,
  cleanFileName,
  contentTypeFor,
  derivativeKindsFor,
  toolAtLeast,
  type BcfTopicPreview,
  type IssueStatus,
  type PrincipalRef,
} from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '@cde/db';
import { getActor, requireDocumentAccess, type Actor } from '../access/access.js';
import { audit } from '../access/audit.js';
import { BcfFormatError, readBcf, type BcfTopic } from '../bcf/bcf.js';
import { forbidden, HttpError, notFound } from '../http/errors.js';
import type { JobQueue } from '../infra/jobs.js';
import type { FileStorage } from '../infra/storage.js';
import {
  issueAccess,
  issueInclude,
  issueState,
  resolvePlacement,
  typeVisibleTo,
  type IssueAccess,
} from '../issues/service.js';
import { activeStatuses } from '../issues/config.js';
import { createRecord, notifyRecord, queueEmails, withRecordRetry } from '../records/service.js';
import { assertAssignable } from './issues.js';
import type { UserStore } from './me.js';
import type { HeavyGate } from '../http/heavy.js';

type Tx = Prisma.TransactionClient;
const idParams = z.object({ id: z.uuid() });
const TITLE_MAX = 300;
const DESCRIPTION_MAX = 10_000;
const ATTACHMENT_MAX_BYTES = 50 * 1024 * 1024;
/** JSON gövdesi: base64 dosya (4/3) + yerleşimler */
const BODY_LIMIT = 80 * 1024 * 1024;

const dateIn = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);

export function issueBcfRoutes({
  db,
  users,
  storage,
  jobs,
  heavy,
}: {
  db: PrismaClient;
  users: UserStore;
  storage: FileStorage;
  jobs: JobQueue;
  heavy: HeavyGate;
}) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    /** IFC sürümü, kişinin dosyayı görmesi ve Issues'ta "Sorunları yönet" (Forma) */
    const load = async (actor: Actor, versionId: string) => {
      const version = await db.version.findUnique({
        where: { id: versionId },
        include: {
          document: { select: { name: true, projectId: true, folderId: true, deletedAt: true } },
        },
      });
      if (!version || version.document.deletedAt) throw notFound('Version');
      await requireDocumentAccess(db, actor, version.document.folderId);
      if (!derivativeKindsFor(version.document.name).includes('fragments'))
        throw new HttpError(400, 'not_model', 'BCF can only be imported into a 3D model (IFC)');
      const access = await issueAccess(db, actor, version.document.projectId);
      if (!toolAtLeast('issues', access.level, 'manage')) throw forbidden();
      return { version, projectId: version.document.projectId, access };
    };

    const parse = (base64: string) => {
      try {
        return readBcf(new Uint8Array(Buffer.from(base64, 'base64')));
      } catch (err) {
        if (err instanceof BcfFormatError) throw new HttpError(400, 'invalid_bcf', err.message);
        throw err;
      }
    };

    /**
     * Konu kimliğiyle eşleşen Issue'lar: dışa aktarılmış (kimlik = Issue) ya da daha önce alınmış.
     * Görünürlük Issue kurallarıyla (tip görünürlüğü dahil) hesaplanır: görünmeyen eşleşmenin
     * numarası/durumu söylenmez ve güncellenmez (2.12 bulgu 1).
     */
    const existingIssues = async (projectId: string, guids: string[], access: IssueAccess) => {
      const rows = await db.record.findMany({
        where: {
          projectId,
          tool: 'issues',
          OR: [{ id: { in: guids } }, { issue: { bcfGuid: { in: guids } } }],
        },
        include: issueInclude,
      });
      return (guid: string): Existing | null => {
        const row = rows.find((r) => r.id === guid || r.issue?.bcfGuid === guid);
        if (!row) return null;
        const state = issueState(row, access);
        const visible = canViewRecord(access.level, state, access.subject);
        return {
          id: row.id,
          number: row.number,
          deletedAt: row.deletedAt,
          status: row.status as IssueStatus,
          visible,
          editable: visible && canRecord(access.level, state, access.subject, 'edit'),
        };
      };
    };

    const topicError = (t: BcfTopic, existing: Existing | null) => {
      if (!t.title.trim()) return 'No title';
      if (t.title.length > TITLE_MAX) return `The title is longer than ${TITLE_MAX} characters`;
      if ((t.description ?? '').length > DESCRIPTION_MAX)
        return `The description is longer than ${DESCRIPTION_MAX} characters`;
      if (existing && !existing.visible)
        return 'This topic’s Guid clashes with another record in the project; it cannot be imported';
      if (existing?.deletedAt) return 'This Issue is deleted; restore it before importing';
      if (existing && !existing.editable) return 'You do not have permission to edit this Issue';
      return null;
    };

    r.post(
      '/versions/:id/bcf/preview',
      {
        bodyLimit: BODY_LIMIT,
        schema: {
          params: idParams,
          body: bcfPreviewRequestSchema,
          response: { 200: bcfPreviewSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId, access } = await load(actor, request.params.id);
        // Zip açma ve XML okuma olay döngüsünde: kişi başına tek iş (2.12 bulgu 4)
        const release = heavy.acquire(actor.id);
        try {
          const bcf = parse(request.body.file);
          const errors = [...bcf.problems];
          if (bcf.topics.length === 0) errors.push('The BCF file has no topics (Issues)');
          if (bcf.topics.length > BCF_IMPORT_LIMIT)
            errors.push(`A BCF file can contain at most ${BCF_IMPORT_LIMIT} topics`);
          const find = await existingIssues(
            projectId,
            bcf.topics.map((t) => t.guid),
            access,
          );
          const topics: BcfTopicPreview[] = bcf.topics.slice(0, BCF_IMPORT_LIMIT).map((t) => {
            const existing = find(t.guid);
            const vp = t.viewpoints[0];
            return {
              guid: t.guid,
              title: t.title,
              status: bcfStatusToIssue(t.status),
              priority: bcfPriorityToIssue(t.priority ?? undefined),
              elementGuid: vp?.selection[0] ?? null,
              camera: vp?.camera
                ? { position: vp.camera.position, direction: vp.camera.direction }
                : null,
              comments: t.comments.length,
              attachments: t.documents.length + t.viewpoints.filter((v) => v.snapshot).length,
              existing: existing?.visible
                ? {
                    id: existing.id,
                    number: existing.number,
                    deleted: existing.deletedAt !== null,
                  }
                : null,
              error: topicError(t, existing),
            };
          });
          return { version: bcf.version, topics, errors };
        } finally {
          release();
        }
      },
    );

    r.post(
      '/versions/:id/bcf/import',
      {
        bodyLimit: BODY_LIMIT,
        schema: {
          params: idParams,
          body: bcfImportRequestSchema,
          response: { 200: bcfImportResultSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { version, projectId, access } = await load(actor, request.params.id);
        const release = heavy.acquire(actor.id);
        try {
          const b = request.body;
          const bcf = parse(b.file);
          if (bcf.topics.length > BCF_IMPORT_LIMIT)
            throw new HttpError(
              400,
              'too_many_topics',
              `A BCF file can contain at most ${BCF_IMPORT_LIMIT} topics`,
            );
          const type = b.typeId
            ? await db.issueType.findUnique({
                where: { id: b.typeId },
                include: { category: true },
              })
            : null;
          if (b.typeId) {
            if (!type || type.category.projectId !== projectId || !typeVisibleTo(access, type.id))
              throw new HttpError(400, 'invalid_type', 'Issue type not found');
            if (!type.active || !type.category.active)
              throw new HttpError(
                400,
                'inactive_type',
                'This type is inactive; an Issue cannot be created',
              );
          }
          if (b.assignee) await assertAssignable(db, projectId, access, b.assignee);

          const find = await existingIssues(
            projectId,
            bcf.topics.map((t) => t.guid),
            access,
          );
          // AssignedTo e-postası projedeki doğrulanmış üyeyle eşleşirse ona atanır
          const members = await db.projectMember.findMany({
            where: { projectId, user: { emailVerified: true } },
            select: { userId: true, user: { select: { email: true } } },
          });
          const memberByEmail = (email: string | null) =>
            email
              ? members.find((m) => m.user.email?.toLowerCase() === email.toLowerCase())?.userId
              : undefined;

          const active = await activeStatuses(db, projectId);
          const created: string[] = [];
          const updated: string[] = [];
          const failed: { guid: string; message: string }[] = [];
          const emails: string[] = [];
          for (const guid of new Set(b.topics)) {
            const t = bcf.topics.find((x) => x.guid === guid);
            try {
              if (!t) throw new HttpError(400, 'topic_missing', 'The topic is not in the file');
              const existing = find(t.guid);
              const newType = () => {
                if (!type)
                  throw new HttpError(400, 'type_required', 'Choose a type for new Issues');
                return type.id;
              };
              const err = topicError(t, existing);
              if (err) throw new HttpError(400, 'invalid_topic', err);
              const p = b.placements[t.guid];
              const placement = p
                ? await resolvePlacement(db, actor, projectId, {
                    kind: 'model',
                    versionId: version.id,
                    ...p,
                  })
                : null;
              const memberId = memberByEmail(t.assignedTo);
              const assignee: PrincipalRef | null = memberId
                ? { principalType: 'member', principalId: memberId }
                : b.assignee;
              if (assignee && memberId) await assertAssignable(db, projectId, access, assignee);
              const result = await withRecordRetry(() =>
                db.$transaction((tx) =>
                  existing
                    ? updateFromTopic(
                        tx,
                        actor,
                        projectId,
                        existing.id,
                        t,
                        placement,
                        access,
                        active,
                      )
                    : createFromTopic(tx, actor, projectId, newType(), t, assignee, placement),
                ),
              );
              await saveAttachments(storage, db, actor, projectId, result.id, t);
              (existing ? updated : created).push(result.id);
              emails.push(...result.emailIds);
            } catch (err) {
              if (!(err instanceof HttpError)) throw err;
              failed.push({ guid, message: err.message });
            }
          }
          await audit(db, {
            projectId,
            actorId: actor.id,
            action: 'issue.bcf.import',
            entityType: 'version',
            entityId: version.id,
            data: {
              version: bcf.version,
              created: created.length,
              updated: updated.length,
              failed: failed.length,
            },
          });
          await queueEmails(jobs, request.log, emails);
          return { created, updated, failed };
        } finally {
          release();
        }
      },
    );
  };
}

type Placement = Awaited<ReturnType<typeof resolvePlacement>> | null;
interface Existing {
  id: string;
  number: number;
  deletedAt: Date | null;
  status: IssueStatus;
  /** Kişi bu Issue'yu görebilir mi (görmüyorsa varlığı söylenmez) */
  visible: boolean;
  editable: boolean;
}

const commentBody = (c: BcfTopic['comments'][number]) =>
  `${c.text}\n\n— ${c.author || 'BCF'}, ${c.date.toISOString().slice(0, 10)} (BCF)`;

async function createFromTopic(
  tx: Tx,
  actor: Actor,
  projectId: string,
  typeId: string,
  t: BcfTopic,
  assignee: PrincipalRef | null,
  placement: Placement,
) {
  // Forma: kapalı dışındakiler "Açık"; zorunlu alanlar BCF'de işaretlenmez (denetlenmez)
  const record = await createRecord(tx, {
    projectId,
    tool: 'issues',
    title: t.title.trim(),
    status: bcfStatusToIssue(t.status),
    createdById: actor.id,
    published: true,
    participants: assignee ? [{ kind: 'assignee', ...assignee }] : [],
  });
  await tx.issue.create({
    data: {
      recordId: record.id,
      typeId,
      description: t.description,
      priority: bcfPriorityToIssue(t.priority ?? undefined),
      dueDate: dateIn(t.dueDate),
      bcfGuid: t.guid,
    },
  });
  if (placement) await tx.issuePlacement.create({ data: placementRow(record.id, placement) });
  for (const c of t.comments)
    await tx.recordComment.create({
      data: { recordId: record.id, authorId: actor.id, body: commentBody(c), bcfGuid: c.guid },
    });
  await tx.recordActivity.create({
    data: { recordId: record.id, actorId: actor.id, kind: 'bcf_import', data: { guid: t.guid } },
  });
  await audit(tx, {
    projectId,
    actorId: actor.id,
    action: 'issue.create',
    entityType: 'record',
    entityId: record.id,
    data: { number: record.number, title: record.title, bcf: t.guid },
  });
  const emailIds = await notifyRecord(tx, {
    recordId: record.id,
    kind: assignee ? 'record.assigned' : 'record.created',
    actorId: actor.id,
  });
  return { id: record.id, emailIds };
}

/** Yeniden içe aktarma: başlık, açıklama, durum, öncelik, termin, yerleşim; yeni yorumlar eklenir */
async function updateFromTopic(
  tx: Tx,
  actor: Actor,
  projectId: string,
  recordId: string,
  t: BcfTopic,
  placement: Placement,
  access: IssueAccess,
  active: readonly IssueStatus[],
) {
  // Önizleme/eşleme ile yazma arasında silinmiş ya da yetki değişmiş olabilir: satır kilitlenip
  // kurallar güncel halde yeniden denetlenir
  await tx.$queryRaw`SELECT 1 FROM records WHERE id = ${recordId}::uuid FOR UPDATE`;
  const row = await tx.record.findUniqueOrThrow({ where: { id: recordId }, include: issueInclude });
  const state = issueState(row, access);
  if (!canViewRecord(access.level, state, access.subject))
    throw new HttpError(
      400,
      'invalid_topic',
      'This topic’s Guid clashes with another record in the project; it cannot be imported',
    );
  if (row.deletedAt)
    throw new HttpError(409, 'deleted', 'This Issue is deleted; restore it before importing');
  if (!canRecord(access.level, state, access.subject, 'edit'))
    throw new HttpError(403, 'forbidden', 'You do not have permission to edit this Issue');
  const status = bcfStatusToIssue(t.status);
  const from = row.status as IssueStatus;
  // Taslağın durumu BCF ile değişmez (yayımlama yalnızca Issue ekranından). Açık/kapalı dışındaki
  // iç durumlar (ör. Devam ediyor) BCF "açık" dediğinde korunur.
  const nextStatus: IssueStatus =
    from === 'draft' ? 'draft' : status === 'closed' ? 'closed' : from === 'closed' ? 'open' : from;
  if (!canChangeIssueStatus(access.level, state, access.subject, from, nextStatus, active))
    throw new HttpError(403, 'forbidden', 'You do not have permission for this status change');
  const fields: string[] = [];
  if (row.title !== t.title.trim()) fields.push('title');
  if (row.status !== nextStatus) fields.push('status');
  if ((row.issue?.description ?? null) !== t.description) fields.push('description');
  await tx.record.update({
    where: { id: recordId },
    data: { title: t.title.trim(), status: nextStatus },
  });
  await tx.issue.update({
    where: { recordId },
    data: {
      description: t.description,
      priority: bcfPriorityToIssue(t.priority ?? undefined) ?? row.issue?.priority ?? null,
      dueDate: dateIn(t.dueDate) ?? row.issue?.dueDate ?? null,
    },
  });
  if (placement) {
    await tx.issuePlacement.deleteMany({ where: { recordId } });
    await tx.issuePlacement.create({ data: placementRow(recordId, placement) });
    fields.push('placement');
  }
  // Aynı BCF yorumu ikinci kez eklenmez (kimlik), dışa aktarılan kendi yorumumuz da (kimlik = yorum)
  const known = await tx.recordComment.findMany({
    where: {
      recordId,
      OR: [
        { bcfGuid: { in: t.comments.map((c) => c.guid) } },
        { id: { in: t.comments.map((c) => c.guid) } },
      ],
    },
    select: { id: true, bcfGuid: true },
  });
  let added = 0;
  for (const c of t.comments) {
    if (known.some((k) => k.id === c.guid || k.bcfGuid === c.guid)) continue;
    await tx.recordComment.create({
      data: { recordId, authorId: actor.id, body: commentBody(c), bcfGuid: c.guid },
    });
    added++;
  }
  await tx.recordActivity.create({
    data: { recordId, actorId: actor.id, kind: 'bcf_update', data: { fields, comments: added } },
  });
  await audit(tx, {
    projectId,
    actorId: actor.id,
    action: 'issue.update',
    entityType: 'record',
    entityId: recordId,
    data: { fields, bcf: t.guid },
  });
  return { id: recordId, emailIds: [] as string[] };
}

function placementRow(recordId: string, p: NonNullable<Placement>) {
  return {
    recordId,
    documentId: p.documentId,
    versionId: p.versionId,
    kind: p.kind,
    page: p.page,
    x: p.x,
    y: p.y,
    data: p.data ?? {},
  };
}

/** Anlık görüntüler ve belgeler Issue eki olur; aynı adlı ek varsa tekrar eklenmez */
async function saveAttachments(
  storage: FileStorage,
  db: PrismaClient,
  actor: Actor,
  projectId: string,
  recordId: string,
  t: BcfTopic,
) {
  const files = [
    ...t.viewpoints.flatMap((v) => (v.snapshot ? [v.snapshot] : [])),
    ...t.documents,
  ].filter((f) => f.bytes.length > 0 && f.bytes.length <= ATTACHMENT_MAX_BYTES);
  if (!files.length) return;
  const existing = new Set(
    (
      await db.recordAttachment.findMany({
        where: { recordId, deletedAt: null },
        select: { name: true },
      })
    ).map((a) => a.name),
  );
  for (const f of files) {
    // Ad dosyadan gelir (BCF 3.0'da serbest metin): normal yükleme kuralıyla temizlenir (2.12 bulgu 11)
    const name = cleanFileName(f.name);
    if (existing.has(name)) continue;
    existing.add(name);
    const storageKey = `projects/${projectId}/records/${recordId}/${randomUUID()}/${name}`;
    const contentType = contentTypeFor(name);
    await storage.put(storageKey, f.bytes, contentType);
    await db.$transaction(async (tx) => {
      const a = await tx.recordAttachment.create({
        data: {
          recordId,
          storageKey,
          name,
          sizeBytes: BigInt(f.bytes.length),
          contentType,
          createdById: actor.id,
        },
      });
      await tx.recordActivity.create({
        data: { recordId, actorId: actor.id, kind: 'attachment', data: { name } },
      });
      await audit(tx, {
        projectId,
        actorId: actor.id,
        action: 'attachment.create',
        entityType: 'attachment',
        entityId: a.id,
        data: { recordId, name, sizeBytes: f.bytes.length, source: 'bcf' },
      });
    });
  }
}
