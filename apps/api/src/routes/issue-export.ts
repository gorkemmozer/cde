// Issue dışa aktarma (dilim 2.6c): XLSX özet, PDF özet ve ayrıntılı rapor; yanıt dosyanın kendisi.
// Kişi yalnızca görebildiklerini alır (liste ile aynı kural, `listIssues`).
import {
  BCF_EXPORT_LIMIT,
  ISSUE_EXPORT_LIMITS,
  issueExportSchema,
  issueListQuerySchema,
} from '@cde/shared';
import { writeBcf } from '../bcf/bcf.js';
import { bcfTopics } from '../bcf/export.js';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PrismaClient } from '@cde/db';
import { getActor } from '../access/access.js';
import { audit } from '../access/audit.js';
import { displayName } from '../access/principals.js';
import { HttpError } from '../http/errors.js';
import { contentDisposition, type FileStorage } from '../infra/storage.js';
import { loadCustomFields } from '../issues/config.js';
import { listIssues } from '../issues/list.js';
import {
  issuesDetailPdf,
  issuesSummaryPdf,
  issuesXlsx,
  type ReportComment,
  type ReportData,
} from '../issues/reports.js';
import { issueAccess } from '../issues/service.js';
import type { UserStore } from './me.js';
import type { HeavyGate } from '../http/heavy.js';

/** Ayrıntılı raporda fotoğraf sınırları (bellek ve süre) */
const PHOTOS_PER_ISSUE = 6;
const PHOTOS_TOTAL = 300;
const PHOTO_MAX_BYTES = 8 * 1024 * 1024;
/** Rapordaki fotoğrafların toplam boyutu (bellek; 2.12 bulgu 4) */
const PHOTOS_TOTAL_BYTES = 150 * 1024 * 1024;
const PHOTO_TYPES = ['image/png', 'image/jpeg'];

const CONTENT_TYPES = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  // BCF bir zip arşividir; tarayıcı açmaya çalışmasın
  bcf: 'application/octet-stream',
} as const;

export function issueExportRoutes({
  db,
  users,
  storage,
  heavy,
}: {
  db: PrismaClient;
  users: UserStore;
  storage: FileStorage;
  heavy: HeavyGate;
}) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.post(
      '/projects/:projectId/issues/export',
      { schema: { params: z.object({ projectId: z.uuid() }), body: issueExportSchema } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const access = await issueAccess(db, actor, projectId);
        // Rapor ve BCF bellekte, olay döngüsünde üretilir: kişi başına tek iş (2.12 bulgu 4)
        const release = heavy.acquire(actor.id);
        try {
          const b = request.body;
          const query = issueListQuerySchema.parse(b.query ?? {});
          const limit =
            b.format === 'bcf'
              ? BCF_EXPORT_LIMIT
              : b.format === 'xlsx'
                ? ISSUE_EXPORT_LIMITS.xlsx
                : b.layout === 'detail'
                  ? ISSUE_EXPORT_LIMITS.pdfDetail
                  : ISSUE_EXPORT_LIMITS.pdfSummary;
          const all = await listIssues(db, access, projectId, query, {
            scan: ISSUE_EXPORT_LIMITS.xlsx,
            ids: b.ids,
          });
          const issues = all.slice(0, limit);
          const ids = issues.map((i) => i.id);
          const detail = b.format === 'pdf' && b.layout === 'detail';

          const [project, me, customFields] = await Promise.all([
            db.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true } }),
            db.user.findUniqueOrThrow({
              where: { id: actor.id },
              select: { name: true, username: true },
            }),
            loadCustomFields(db, projectId),
          ]);
          const comments = new Map<string, ReportComment[]>();
          if (detail && b.options.comments) {
            const rows = await db.recordComment.findMany({
              where: { recordId: { in: ids }, deletedAt: null },
              include: { author: { select: { name: true, username: true } } },
              orderBy: { createdAt: 'asc' },
            });
            for (const c of rows)
              comments.set(c.recordId, [
                ...(comments.get(c.recordId) ?? []),
                { author: displayName(c.author), createdAt: c.createdAt, body: c.body },
              ]);
          }
          const photos = new Map<string, Buffer[]>();
          if (detail && b.options.photos) {
            const rows = await db.recordAttachment.findMany({
              where: { recordId: { in: ids }, deletedAt: null, contentType: { in: PHOTO_TYPES } },
              orderBy: { createdAt: 'asc' },
              select: { recordId: true, storageKey: true },
            });
            let total = 0;
            let totalBytes = 0;
            for (const a of rows) {
              const list = photos.get(a.recordId) ?? [];
              if (list.length >= PHOTOS_PER_ISSUE || total >= PHOTOS_TOTAL) continue;
              if (totalBytes >= PHOTOS_TOTAL_BYTES) break;
              const bytes = await storage.read(a.storageKey, PHOTO_MAX_BYTES);
              if (!bytes) continue;
              photos.set(a.recordId, [...list, bytes]);
              total++;
              totalBytes += bytes.length;
            }
          }

          const data: ReportData = {
            title: b.title,
            projectName: project.name,
            exportedBy: displayName(me),
            exportedAt: new Date(),
            issues,
            omitted: all.length - issues.length,
            customFields,
            options: b.options,
            comments,
            photos,
          };
          const file =
            b.format === 'bcf'
              ? writeBcf(await bcfTopics(db, storage, issues), b.bcfVersion)
              : b.format === 'xlsx'
                ? await issuesXlsx(data)
                : detail
                  ? await issuesDetailPdf(data)
                  : await issuesSummaryPdf(data);
          if (!file.length) throw new HttpError(500, 'report_failed', 'Rapor üretilemedi');

          await audit(db, {
            projectId,
            actorId: actor.id,
            action: 'issue.export',
            entityType: 'project',
            entityId: projectId,
            data: {
              format: b.format,
              layout: b.layout,
              ...(b.format === 'bcf' && { bcfVersion: b.bcfVersion }),
              count: issues.length,
              omitted: data.omitted,
              selected: b.ids?.length ?? null,
            },
          });
          const safeTitle = b.title.replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim() || 'Issue raporu';
          return reply
            .header('content-type', CONTENT_TYPES[b.format])
            .header('content-disposition', contentDisposition(`${safeTitle}.${b.format}`))
            .header('cache-control', 'no-store')
            .send(file);
        } finally {
          release();
        }
      },
    );
  };
}
