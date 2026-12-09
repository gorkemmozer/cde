// RFI dışa aktarma (dilim 3.1e): XLSX liste, PDF özet ve ayrıntılı rapor; yanıt dosyanın kendisi.
// Kişi yalnızca görebildiklerini alır (liste ile aynı kural, `canViewRfi`).
import { canViewRfi, RFI_EXPORT_LIMITS, rfiExportSchema, type RfiResponse } from '@cde/shared';
import type { PrismaClient } from '@cde/db';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getActor } from '../access/access.js';
import { audit } from '../access/audit.js';
import { displayName } from '../access/principals.js';
import { HttpError } from '../http/errors.js';
import type { HeavyGate } from '../http/heavy.js';
import { contentDisposition, type FileStorage } from '../infra/storage.js';
import type { ReportComment } from '../reports/common.js';
import { loadReportPhotos } from '../reports/photos.js';
import { loadRfiCustomFields } from '../rfis/fields.js';
import { rfisDetailPdf, rfisSummaryPdf, rfisXlsx, type RfiReportData } from '../rfis/reports.js';
import { rfiAccess, rfiInclude, rfiState, toRfis } from '../rfis/service.js';
import type { UserStore } from './me.js';

const CONTENT_TYPES = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
} as const;

export function rfiExportRoutes({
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
      '/projects/:projectId/rfis/export',
      { schema: { params: z.object({ projectId: z.uuid() }), body: rfiExportSchema } },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const access = await rfiAccess(db, actor, projectId);
        // Rapor bellekte, olay döngüsünde üretilir: kişi başına tek iş (2.12 bulgu 4)
        const release = heavy.acquire(actor.id);
        try {
          const b = request.body;
          const detail = b.format === 'pdf' && b.layout === 'detail';
          const limit =
            b.format === 'xlsx'
              ? RFI_EXPORT_LIMITS.xlsx
              : detail
                ? RFI_EXPORT_LIMITS.pdfDetail
                : RFI_EXPORT_LIMITS.pdfSummary;
          const rows = await db.record.findMany({
            where: {
              projectId,
              tool: 'rfis',
              deletedAt: null,
              ...(b.ids && { id: { in: b.ids } }),
            },
            include: rfiInclude,
            orderBy: { number: 'desc' },
            take: RFI_EXPORT_LIMITS.xlsx,
          });
          const visible = rows.filter((row) =>
            canViewRfi(rfiState(row), access.subject, access.level, access.settings),
          );
          const rfis = await toRfis(db, visible.slice(0, limit), access);
          const ids = rfis.map((x) => x.id);

          const [project, me, customFields] = await Promise.all([
            db.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true } }),
            db.user.findUniqueOrThrow({
              where: { id: actor.id },
              select: { name: true, username: true },
            }),
            loadRfiCustomFields(db, projectId),
          ]);
          const user = { select: { name: true, username: true } } as const;
          const responses = new Map<string, RfiResponse[]>();
          if (detail && b.options.responses) {
            const list = await db.rfiResponse.findMany({
              where: { recordId: { in: ids } },
              include: { author: { select: { id: true, name: true, username: true } } },
              orderBy: { createdAt: 'asc' },
            });
            for (const x of list)
              responses.set(x.recordId, [
                ...(responses.get(x.recordId) ?? []),
                {
                  id: x.id,
                  author: { id: x.author.id, name: displayName(x.author) },
                  kind: x.kind as RfiResponse['kind'],
                  body: x.body,
                  createdAt: x.createdAt.toISOString(),
                  updatedAt: x.updatedAt.toISOString(),
                },
              ]);
          }
          const comments = new Map<string, ReportComment[]>();
          if (detail && b.options.comments) {
            const list = await db.recordComment.findMany({
              where: { recordId: { in: ids }, deletedAt: null },
              include: { author: user },
              orderBy: { createdAt: 'asc' },
            });
            for (const c of list)
              comments.set(c.recordId, [
                ...(comments.get(c.recordId) ?? []),
                { author: displayName(c.author), createdAt: c.createdAt, body: c.body },
              ]);
          }
          const photos =
            detail && b.options.photos
              ? await loadReportPhotos(db, storage, ids)
              : new Map<string, Buffer[]>();

          const data: RfiReportData = {
            title: b.title,
            projectName: project.name,
            exportedBy: displayName(me),
            exportedAt: new Date(),
            rfis,
            omitted: visible.length - rfis.length,
            customFields,
            options: b.options,
            responses,
            comments,
            photos,
          };
          const file =
            b.format === 'xlsx'
              ? await rfisXlsx(data)
              : detail
                ? await rfisDetailPdf(data)
                : await rfisSummaryPdf(data);
          if (!file.length)
            throw new HttpError(500, 'report_failed', 'The report could not be generated');

          await audit(db, {
            projectId,
            actorId: actor.id,
            action: 'rfi.export',
            entityType: 'project',
            entityId: projectId,
            data: {
              format: b.format,
              layout: b.layout,
              count: rfis.length,
              omitted: data.omitted,
              selected: b.ids?.length ?? null,
            },
          });
          const safeTitle = b.title.replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim() || 'RFI report';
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
