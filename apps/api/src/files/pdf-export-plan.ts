// İşaretlemeli PDF dışa aktarma planı (dilim 2.10d, ADR 0023): dosyalar (`planZip` ile aynı yetki ve
// adlar) ve her dosyaya işlenecek işaretleme/pinler. Görünürlük görüntüleyicideki kurallarla aynı:
// yayımlanmamış işaretlemeyi yalnızca oluşturan, Issue'yu yalnızca görebilen alır.
import {
  canMarkup,
  canViewRecord,
  isBrowserViewable,
  ISSUE_PIN_COLORS,
  issueStatusSchema,
  markupShapeSchema,
  markupStyleSchema,
  PDF_EXPORT_LIMITS,
  type NameAttribute,
  type NameDelimiter,
  type PdfExportOptions,
} from '@cde/shared';
import type { PrismaClient } from '@cde/db';
import { projectFolderLevels, requireProjectAccess, type Actor } from '../access/access.js';
import { HttpError } from '../http/errors.js';
import { issueAccess, issueInclude, issueState } from '../issues/service.js';
import { markupState } from '../markups/service.js';
import type { ExportMarkup, ExportPin } from './pdf-export.js';
import { compactSize, planZip, type ZipFileEntry } from './zip.js';

export interface PdfExportRequest {
  documentIds: string[];
  options: PdfExportOptions;
  nameAttributes: NameAttribute[];
  delimiter: NameDelimiter;
}

export async function planPdfExport(
  db: PrismaClient,
  actor: Actor,
  projectId: string,
  input: PdfExportRequest,
) {
  const plan = await planZip(db, actor, projectId, { ...input, folderIds: [] });
  const docs = await db.document.findMany({
    where: { id: { in: plan.files.map((f) => f.documentId) } },
    select: { id: true, name: true, folderId: true },
  });
  for (const d of docs)
    if (!isBrowserViewable(d.name))
      throw new HttpError(400, 'not_pdf', `Yalnızca PDF dışa aktarılabilir: "${d.name}"`);
  const big = plan.files.find((f) => f.sizeBytes > PDF_EXPORT_LIMITS.fileBytes);
  if (big)
    throw new HttpError(400, 'export_too_large', `Dosya başına en çok 200 MB: "${big.path}"`);
  if (plan.totalBytes > PDF_EXPORT_LIMITS.totalBytes)
    throw new HttpError(
      400,
      'export_too_large',
      `Tek seferde en çok 1 GB dışa aktarılabilir (seçim: ${compactSize(plan.totalBytes)})`,
    );
  return { ...plan, folderOf: new Map(docs.map((d) => [d.id, d.folderId])) };
}

/** Dosyaların işaretleme ve pinleri; yetki bir kez hesaplanır */
export async function overlayLoader(
  db: PrismaClient,
  actor: Actor,
  projectId: string,
  options: PdfExportOptions,
) {
  const subject = await requireProjectAccess(db, actor, projectId, 'project.read');
  const levels = await projectFolderLevels(db, projectId, subject);
  const wantsIssues = options.publishedIssues || options.unpublishedIssues;
  const access = wantsIssues ? await issueAccess(db, actor, projectId) : null;

  return async (
    file: ZipFileEntry,
    folderId: string,
  ): Promise<{ markups: ExportMarkup[]; pins: ExportPin[] }> => {
    const level = levels.levels.get(folderId);
    const rows =
      options.publishedMarkups || options.unpublishedMarkups
        ? await db.markup.findMany({
            where: {
              versionId: file.versionId,
              OR: [
                ...(options.publishedMarkups ? [{ published: true }] : []),
                ...(options.unpublishedMarkups
                  ? [{ published: false, createdById: actor.id }]
                  : []),
              ],
              // Silinen Issue'nun işaretlemeleri gizlidir (ADR 0016)
              NOT: { issue: { is: { deletedAt: { not: null } } } },
            },
            orderBy: { createdAt: 'asc' },
          })
        : [];
    const markups = rows
      .filter((m) => canMarkup(level, markupState(m, actor.id), 'view'))
      .flatMap((m) => {
        const shape = markupShapeSchema.safeParse(m.shape);
        const style = markupStyleSchema.safeParse(m.style);
        return shape.success && style.success
          ? [{ page: m.page, shape: shape.data, style: style.data }]
          : [];
      });

    const pins: ExportPin[] = [];
    if (access?.level) {
      const records = await db.record.findMany({
        where: {
          projectId,
          tool: 'issues',
          deletedAt: null,
          placement: { documentId: file.documentId, kind: 'pdf' },
        },
        include: issueInclude,
        orderBy: { number: 'asc' },
      });
      for (const row of records) {
        const state = issueState(row, access);
        if (!canViewRecord(access.level, state, access.subject)) continue;
        if (!(state.published ? options.publishedIssues : options.unpublishedIssues)) continue;
        const p = row.placement;
        if (!p || p.page === null || p.x === null || p.y === null) continue;
        const status = issueStatusSchema.safeParse(row.status);
        pins.push({
          page: p.page,
          x: p.x,
          y: p.y,
          label: String(row.number),
          color: ISSUE_PIN_COLORS[status.success ? status.data : 'open'],
          // Başka sürüme konmuş pin soluk (görüntüleyicideki gibi)
          dimmed: p.versionId !== file.versionId,
        });
      }
    }
    return { markups, pins };
  };
}
