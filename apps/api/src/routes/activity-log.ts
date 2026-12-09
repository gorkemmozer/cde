// Proje işlem kaydı (dilim 2.11a, ADR 0025): proje yöneticisi `audit_logs` kayıtlarını süzer, sayfalar
// ve CSV olarak dışa aktarır. Hedef adları (dosya, klasör, Issue, kişi…) toplu sorgularla çözülür;
// silinmiş hedefte kayıttaki ad kullanılır.
import {
  ACTIVITY_CATEGORY_LABELS,
  ACTIVITY_EXPORT_LIMIT,
  ACTIVITY_PAGE_SIZE,
  activityCategory,
  activityCategoryFilter,
  activityDetails,
  activityLabel,
  activityLogQuerySchema,
  activityLogSchema,
  zonedDayStart,
  neutralizeFormula,
  sortByName,
  type AuditLogItem,
} from '@cde/shared';
import type { Prisma, PrismaClient } from '@cde/db';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getActor, requireProjectAccess } from '../access/access.js';
import { audit } from '../access/audit.js';
import { displayName } from '../access/principals.js';
import type { UserStore } from './me.js';

const projectParams = z.object({ projectId: z.uuid() });

type Query = z.output<typeof activityLogQuerySchema>;

/** Gün sınırları projenin saat diliminde (2.11b) */
function whereOf(projectId: string, q: Query, timeZone: string): Prisma.AuditLogWhereInput {
  const and: Prisma.AuditLogWhereInput[] = [{ projectId }];
  if (q.actors.length) and.push({ actorId: { in: q.actors } });
  if (q.categories.length)
    and.push({
      OR: q.categories.flatMap((c) =>
        activityCategoryFilter(c).map((f) => ({
          AND: [
            { action: { startsWith: f.prefix } },
            ...f.exclude.map((e) => ({ NOT: { action: { startsWith: e } } })),
          ],
        })),
      ),
    });
  if (q.from) and.push({ createdAt: { gte: zonedDayStart(q.from, timeZone) } });
  if (q.to) {
    // Bitiş günü dahil: ertesi günün başlangıcından önce
    const next = new Date(`${q.to}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    and.push({ createdAt: { lt: zonedDayStart(next.toISOString().slice(0, 10), timeZone) } });
  }
  if (q.cursor) and.push({ id: { lt: BigInt(q.cursor) } });
  return { AND: and };
}

type Row = Prisma.AuditLogGetPayload<{
  include: { actor: { select: { id: true; name: true; username: true } } };
}>;

const str = (v: unknown) => (typeof v === 'string' ? v : null);

/** Satırların hedef adlarını türüne göre toplu çözer */
async function resolveTargets(db: PrismaClient, rows: Row[]) {
  const ids = (type: string) => [
    ...new Set(rows.filter((r) => r.entityType === type).map((r) => r.entityId)),
  ];
  const uuid = /^[0-9a-f-]{36}$/i;
  const only = (xs: string[]) => xs.filter((x) => uuid.test(x));
  const [docs, versions, folders, records, users, markups, templates, attrs, projects] =
    await Promise.all([
      db.document.findMany({
        where: { id: { in: only(ids('document')) } },
        select: { id: true, name: true },
      }),
      db.version.findMany({
        where: { id: { in: only(ids('version')) } },
        select: { id: true, number: true, document: { select: { name: true } } },
      }),
      db.folder.findMany({
        where: { id: { in: only(ids('folder')) } },
        select: { id: true, name: true },
      }),
      db.record.findMany({
        where: { id: { in: only(ids('record')) } },
        select: { id: true, number: true, title: true },
      }),
      db.user.findMany({
        where: { id: { in: only(ids('user')) } },
        select: { id: true, name: true, username: true },
      }),
      db.markup.findMany({
        where: { id: { in: only(ids('markup')) } },
        select: { id: true, document: { select: { name: true } } },
      }),
      db.stampTemplate.findMany({
        where: { id: { in: only(ids('stamp_template')) } },
        select: { id: true, name: true },
      }),
      db.fileAttribute.findMany({
        where: { id: { in: only(ids('file_attribute')) } },
        select: { id: true, name: true },
      }),
      db.project.findMany({
        where: { id: { in: only(ids('project')) } },
        select: { id: true, name: true },
      }),
    ]);
  const map = new Map<string, string>();
  for (const d of docs) map.set(`document:${d.id}`, d.name);
  for (const v of versions) map.set(`version:${v.id}`, `${v.document.name} · v${v.number}`);
  for (const f of folders) map.set(`folder:${f.id}`, f.name);
  for (const r of records) map.set(`record:${r.id}`, `#${r.number} ${r.title}`);
  for (const u of users) map.set(`user:${u.id}`, displayName(u));
  for (const m of markups) map.set(`markup:${m.id}`, m.document.name);
  for (const t of templates) map.set(`stamp_template:${t.id}`, t.name);
  for (const a of attrs) map.set(`file_attribute:${a.id}`, a.name);
  for (const p of projects) map.set(`project:${p.id}`, p.name);
  return (r: Row) => {
    const d = (r.data ?? {}) as Record<string, unknown>;
    return map.get(`${r.entityType}:${r.entityId}`) ?? str(d.name) ?? str(d.fileName) ?? null;
  };
}

function toItem(r: Row, target: string | null): AuditLogItem {
  return {
    id: r.id.toString(),
    at: r.createdAt.toISOString(),
    actor: { id: r.actor.id, name: displayName(r.actor) },
    action: r.action,
    label: activityLabel(r.action),
    category: activityCategory(r.action),
    target,
    details: activityDetails(r.action, r.data),
  };
}

const include = { actor: { select: { id: true, name: true, username: true } } } as const;

export function activityLogRoutes({ db, users }: { db: PrismaClient; users: UserStore }) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.get(
      '/projects/:projectId/activity',
      {
        schema: {
          params: projectParams,
          querystring: activityLogQuerySchema,
          response: { 200: activityLogSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        // Yalnızca proje yöneticisi (her klasörün ve aracın kaydını görür)
        await requireProjectAccess(db, actor, projectId, 'project.manage');
        const { timeZone } = await db.project.findUniqueOrThrow({
          where: { id: projectId },
          select: { timeZone: true },
        });
        const rows = await db.auditLog.findMany({
          where: whereOf(projectId, request.query, timeZone),
          include,
          orderBy: { id: 'desc' },
          take: ACTIVITY_PAGE_SIZE + 1,
        });
        const page = rows.slice(0, ACTIVITY_PAGE_SIZE);
        const target = await resolveTargets(db, page);
        const members = await db.projectMember.findMany({
          where: { projectId },
          select: { user: { select: { id: true, name: true, username: true } } },
        });
        const people = new Map<string, { id: string; name: string }>();
        for (const m of members)
          people.set(m.user.id, { id: m.user.id, name: displayName(m.user) });
        for (const row of page)
          people.set(row.actor.id, { id: row.actor.id, name: displayName(row.actor) });
        return {
          items: page.map((row) => toItem(row, target(row))),
          nextCursor:
            rows.length > ACTIVITY_PAGE_SIZE ? (page.at(-1)?.id.toString() ?? null) : null,
          actors: sortByName([...people.values()]),
        };
      },
    );

    // POST: süzgeç gövdede (web `apiDownload` ile kimlikli indirir)
    r.post(
      '/projects/:projectId/activity/export',
      { schema: { params: projectParams, body: activityLogQuerySchema } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        await requireProjectAccess(db, actor, projectId, 'project.manage');
        const query = { ...request.body, cursor: undefined };
        const project = await db.project.findUniqueOrThrow({
          where: { id: projectId },
          select: { name: true, code: true, timeZone: true },
        });
        const rows = await db.auditLog.findMany({
          where: whereOf(projectId, query, project.timeZone),
          include,
          orderBy: { id: 'desc' },
          take: ACTIVITY_EXPORT_LIMIT,
        });
        const target = await resolveTargets(db, rows);
        await db.$transaction((tx) =>
          audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'activity.export',
            entityType: 'project',
            entityId: projectId,
            data: { rows: rows.length, ...request.body },
          }),
        );
        const cell = (v: string) => `"${neutralizeFormula(v).replaceAll('"', '""')}"`;
        const fmt = new Intl.DateTimeFormat('en-GB', {
          timeZone: project.timeZone,
          dateStyle: 'short',
          timeStyle: 'medium',
        });
        const lines = [
          ['Date', 'Person', 'Category', 'Action', 'Target', 'Details', 'Code'],
          ...rows.map((row) => {
            const i = toItem(row, target(row));
            return [
              fmt.format(row.createdAt),
              i.actor.name,
              i.category ? ACTIVITY_CATEGORY_LABELS[i.category] : '',
              i.label,
              i.target ?? '',
              i.details ?? '',
              i.action,
            ];
          }),
        ];
        const csv = `\uFEFF${lines.map((l) => l.map(cell).join(';')).join('\r\n')}`;
        const name = `${project.code}_activity-log_${new Date().toISOString().slice(0, 10)}.csv`;
        return reply
          .header('content-type', 'text/csv; charset=utf-8')
          .header('content-disposition', `attachment; filename="${name.replace(/[^\w.-]/g, '_')}"`)
          .send(csv);
      },
    );
  };
}
