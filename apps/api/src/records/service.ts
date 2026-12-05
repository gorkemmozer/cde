// Ortak kayıt altyapısı (ADR 0013): numara verme, görünürlük durumu, bildirim dağıtımı.
// Araç rotaları (Issues 2.3…) bunları kendi transaction'ları içinde kullanır.
import {
  canViewRecord,
  toolLevel,
  type IssueLevel,
  type Participant,
  type RecordState,
  type Subject,
  type Tool,
} from '@cde/shared';
import { Prisma } from '@cde/db';
import type { FastifyBaseLogger } from 'fastify';
import { displayName } from '../access/principals.js';
import { emailFields, emailModes } from '../notifications/settings.js';
import type { JobQueue } from '../infra/jobs.js';

type Tx = Prisma.TransactionClient;

export interface NewRecord {
  projectId: string;
  tool: Tool;
  title: string;
  status: string;
  createdById: string;
  published: boolean;
  participants: Participant[];
}

/** Proje + araç başına sıradaki numarayla kayıt oluşturur; ilk etkinliği yazar. */
export async function createRecord(tx: Tx, input: NewRecord) {
  const last = await tx.record.aggregate({
    where: { projectId: input.projectId, tool: input.tool },
    _max: { number: true },
  });
  const record = await tx.record.create({
    data: {
      projectId: input.projectId,
      tool: input.tool,
      number: (last._max.number ?? 0) + 1,
      title: input.title,
      status: input.status,
      createdById: input.createdById,
      publishedAt: input.published ? new Date() : null,
      participants: { create: input.participants },
    },
    include: { participants: true },
  });
  await tx.recordActivity.create({
    data: { recordId: record.id, actorId: input.createdById, kind: 'created' },
  });
  return record;
}

/** Eşzamanlı numara çakışmasında (P2002) tekrar dener */
export async function withRecordRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const retry =
        attempt < 5 && err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
      if (!retry) throw err;
    }
  }
}

export function recordState(r: {
  createdById: string;
  publishedAt: Date | null;
  deletedAt: Date | null;
  participants: { kind: Participant['kind']; principalType: string; principalId: string }[];
}): RecordState {
  return {
    createdById: r.createdById,
    published: r.publishedAt !== null,
    deleted: r.deletedAt !== null,
    participants: r.participants.filter(
      (p): p is Participant => p.principalType !== 'all',
    ) as Participant[],
  };
}

/**
 * Kayıttaki bir olay için bildirim yazar (aynı transaction'da). Alıcılar: oluşturan + atananlar +
 * izleyiciler; rol/şirket o anki üyelere açılır; işlemi yapan ve kaydı göremeyen çıkarılır; taslak
 * ve silinmiş kayıtta kimseye gitmez. E-posta isteyen bildirimlerin kimlikleri döner.
 */
export async function notifyRecord(
  tx: Tx,
  input: { recordId: string; kind: string; actorId: string; data?: Record<string, unknown> },
): Promise<string[]> {
  const record = await tx.record.findUniqueOrThrow({
    where: { id: input.recordId },
    include: { participants: true, project: { select: { name: true } } },
  });
  const state = recordState(record);
  if (!state.published || state.deleted) return [];

  const members = await tx.projectMember.findMany({
    where: { projectId: record.projectId },
    select: {
      userId: true,
      isAdmin: true,
      companyId: true,
      roles: { select: { roleId: true } },
    },
  });
  const entries = await tx.toolPermission.findMany({
    where: { projectId: record.projectId, tool: record.tool },
    select: { principalType: true, principalId: true, level: true },
  });
  const subjects: Subject[] = members.map((m) => ({
    userId: m.userId,
    isAdmin: m.isAdmin,
    companyId: m.companyId,
    roleIds: m.roles.map((r) => r.roleId),
  }));
  const involved = (s: Subject) =>
    s.userId === state.createdById ||
    state.participants.some(
      (p) =>
        (p.principalType === 'member' && p.principalId === s.userId) ||
        (p.principalType === 'role' && s.roleIds.includes(p.principalId)) ||
        (p.principalType === 'company' && p.principalId === s.companyId),
    );
  const recipients = subjects.filter(
    (s) =>
      s.userId !== input.actorId &&
      involved(s) &&
      canViewRecord(toolLevel(record.tool, entries, s) as IssueLevel, state, s),
  );
  if (recipients.length === 0) return [];

  const [actor, modes] = await Promise.all([
    tx.user.findUniqueOrThrow({
      where: { id: input.actorId },
      select: { name: true, username: true },
    }),
    // Araç = e-posta konusu (2.11b: anında / günlük özet / kapalı, proje geneli anahtar)
    emailModes(
      tx,
      record.projectId,
      recipients.map((r) => r.userId),
      record.tool,
    ),
  ]);
  const data = {
    tool: record.tool,
    number: record.number,
    title: record.title,
    projectName: record.project.name,
    actorName: displayName(actor),
    ...input.data,
  } as Prisma.InputJsonObject;
  const created = await Promise.all(
    recipients.map((r) =>
      tx.notification.create({
        data: {
          userId: r.userId,
          projectId: record.projectId,
          recordId: record.id,
          kind: input.kind,
          data,
          ...emailFields(modes.get(r.userId)),
        },
        select: { id: true, emailPending: true, emailDigest: true },
      }),
    ),
  );
  // Günlük özettekiler anında kuyruğa girmez (worker özet taraması gönderir)
  return created.filter((n) => n.emailPending && !n.emailDigest).map((n) => n.id);
}

/** Commit sonrası e-posta işleri; eklenemeyenleri worker taraması yeniden kuyruklar */
export async function queueEmails(
  jobs: JobQueue,
  log: FastifyBaseLogger,
  ids: string[],
  opts?: { delayMs?: number },
) {
  for (const notificationId of ids) {
    await jobs.enqueueEmail({ notificationId }, opts).catch((err: unknown) => {
      log.error({ err, notificationId }, 'email job enqueue failed');
    });
  }
}
