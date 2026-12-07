// Toplu indirme (ZIP) – dilim 2.10c, ADR 0022 (Forma: Download Source Files). İki adım: kimlikli
// istekle tek kullanımlık, 5 dakikalık bilet alınır; tarayıcı bileti gezinmeyle açar (Authorization
// başlığı gönderemez) ve ZIP S3'ten akışla, belleğe alınmadan üretilir. Yetki iki adımda da denetlenir.
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import type { Readable } from 'node:stream';
import {
  createPdfExportSchema,
  createZipDownloadSchema,
  PDF_EXPORT_LIMITS,
  ZIP_TICKET_TTL_SECONDS,
  zipDownloadTicketSchema,
} from '@cde/shared';
import type { Prisma, PrismaClient } from '@cde/db';
import { ZipArchive } from 'archiver';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getActor } from '../access/access.js';
import { audit } from '../access/audit.js';
import { exportPdf, PdfExportError } from '../files/pdf-export.js';
import { overlayLoader, planPdfExport, type PdfExportRequest } from '../files/pdf-export-plan.js';
import { planZip, type ZipRequest } from '../files/zip.js';
import { HttpError, notFound } from '../http/errors.js';
import { contentDisposition, type FileStorage } from '../infra/storage.js';
import type { UserStore } from './me.js';
import type { HeavyGate } from '../http/heavy.js';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
/** ZIP32 sınırları: 4 GiB'tan büyük toplam ya da 65 535'ten çok girdi zip64 ister */
const ZIP32_MAX_BYTES = 0xffffffff;
const ZIP32_MAX_ENTRIES = 0xffff;

const pad = (n: number) => String(n).padStart(2, '0');
const stamp = (d: Date) =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}.${pad(d.getMinutes())}`;

export function zipDownloadRoutes({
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

    /** Tek kullanımlık bilet (yalnızca özeti saklanır); bilet isteği türüyle (`kind`) saklanır */
    const issueTicket = async (
      userId: string,
      projectId: string,
      body: Prisma.InputJsonObject,
      plan: { files: unknown[]; totalBytes: number },
    ) => {
      const token = randomBytes(32).toString('base64url');
      const now = new Date();
      await db.$transaction(async (tx) => {
        // Süresi geçmiş biletler burada temizlenir (ayrı tarama gerekmez)
        await tx.downloadTicket.deleteMany({
          where: { expiresAt: { lt: new Date(now.getTime() - 86_400_000) } },
        });
        const ticket = await tx.downloadTicket.create({
          data: {
            tokenHash: hash(token),
            userId,
            projectId,
            request: body,
            expiresAt: new Date(now.getTime() + ZIP_TICKET_TTL_SECONDS * 1000),
          },
        });
        await audit(tx, {
          projectId,
          actorId: userId,
          action: 'download.ticket',
          entityType: 'download_ticket',
          entityId: ticket.id,
          data: { kind: String(body.kind), files: plan.files.length, bytes: plan.totalBytes },
        });
      });
      return token;
    };

    r.post(
      '/projects/:projectId/zip-downloads',
      {
        schema: {
          params: z.object({ projectId: z.uuid() }),
          body: createZipDownloadSchema,
          response: { 201: zipDownloadTicketSchema },
        },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const plan = await planZip(db, actor, projectId, request.body);
        const now = new Date();
        const token = await issueTicket(
          actor.id,
          projectId,
          { kind: 'zip', ...request.body },
          plan,
        );
        return reply.code(201).send({
          path: `/downloads/${token}`,
          fileName: `${plan.baseName}_${stamp(now)}.zip`,
          fileCount: plan.files.length,
          totalBytes: plan.totalBytes,
          expiresInSeconds: ZIP_TICKET_TTL_SECONDS,
        });
      },
    );

    // İşaretlemeli PDF dışa aktarma (2.10d): aynı bilet; tek dosya PDF, birden çoğu ZIP iner
    r.post(
      '/projects/:projectId/pdf-exports',
      {
        schema: {
          params: z.object({ projectId: z.uuid() }),
          body: createPdfExportSchema,
          response: { 201: zipDownloadTicketSchema },
        },
      },
      async (request, reply) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const plan = await planPdfExport(db, actor, projectId, request.body);
        const now = new Date();
        const token = await issueTicket(
          actor.id,
          projectId,
          { kind: 'pdf', ...request.body },
          plan,
        );
        const single = plan.files.length === 1 ? plan.files[0] : undefined;
        return reply.code(201).send({
          path: `/downloads/${token}`,
          fileName: single ? single.path : `Dışa aktarılan_${stamp(now)}.zip`,
          fileCount: plan.files.length,
          totalBytes: plan.totalBytes,
          expiresInSeconds: ZIP_TICKET_TTL_SECONDS,
        });
      },
    );

    // Bilet gizlidir; kimlik başlığı yok (tarayıcı gezinmesi). Hız sınırı IP başına uygulanır.
    r.get(
      '/downloads/:token',
      {
        config: { public: true },
        schema: { params: z.object({ token: z.string().min(20).max(100) }) },
      },
      async (request, reply) => {
        const now = new Date();
        const ticket = await db.downloadTicket.findUnique({
          where: { tokenHash: hash(request.params.token) },
        });
        // İşaretlemeli PDF ağır iş (2.12 bulgu 4): kapı bilet harcanmadan önce alınır, 429 alan
        // aynı bileti yeniden kullanabilir. Akışla giden ZIP'te bağlantı kapanınca bırakılır.
        const heavyKind = (ticket?.request as { kind?: string } | undefined)?.kind === 'pdf';
        const release = ticket && heavyKind ? heavy.acquire(ticket.userId) : () => {};
        let handedOff = false;
        try {
          // Tek kullanımlık: koşullu güncelleme ile ikinci istek (ya da yarış) 404 alır
          const claimed = ticket
            ? await db.downloadTicket.updateMany({
                where: { id: ticket.id, usedAt: null, expiresAt: { gt: now } },
                data: { usedAt: now },
              })
            : { count: 0 };
          if (!ticket || claimed.count !== 1) throw notFound('İndirme bağlantısı');

          // Bilet alındıktan sonra yetki değişmiş olabilir: plan yeniden yapılır
          const actor = { id: ticket.userId, roles: [] };
          const body = ticket.request as { kind?: string };
          if (body.kind === 'pdf') {
            const input = ticket.request as unknown as PdfExportRequest;
            const plan = await planPdfExport(db, actor, ticket.projectId, input);
            const overlays = await overlayLoader(db, actor, ticket.projectId, input.options);
            await db.$transaction(async (tx) => {
              await audit(tx, {
                projectId: ticket.projectId,
                actorId: ticket.userId,
                action: 'download.pdf_export',
                entityType: 'download_ticket',
                entityId: ticket.id,
                data: { files: plan.files.length, options: input.options },
              });
              // Dosya etkinliklerinde "Dışa aktarıldı"
              await tx.auditLog.createMany({
                data: plan.files.map((f) => ({
                  projectId: ticket.projectId,
                  actorId: ticket.userId,
                  action: 'version.export',
                  entityType: 'version',
                  entityId: f.versionId,
                  data: { ticket: ticket.id },
                })),
              });
            });
            /** Dosyayı işler; PDF okunamazsa (parola, bozuk) hata nedeni döner */
            const render = async (f: (typeof plan.files)[number]) => {
              const bytes = await storage.read(f.storageKey, PDF_EXPORT_LIMITS.fileBytes);
              if (!bytes) throw new Error(`S3 nesnesi okunamadı: ${f.storageKey}`);
              const { markups, pins } = await overlays(f, plan.folderOf.get(f.documentId) ?? '');
              return exportPdf(new Uint8Array(bytes), markups, pins);
            };

            const single = plan.files.length === 1 ? plan.files[0] : undefined;
            if (single) {
              const out = await render(single).catch((err: unknown) => {
                if (err instanceof PdfExportError)
                  throw new HttpError(422, 'export_failed', `${single.path}: ${err.message}`);
                throw err;
              });
              return reply
                .header('content-type', 'application/pdf')
                .header('content-disposition', contentDisposition(single.path))
                .header('cache-control', 'no-store')
                .header('x-content-type-options', 'nosniff')
                .send(Buffer.from(out));
            }
            const archive = new ZipArchive({ store: true });
            let stopped = false;
            request.raw.on('close', () => {
              stopped = true;
            });
            archive.on('error', (err) => {
              request.log.error({ err, ticket: ticket.id }, 'export zip failed');
              stopped = true;
            });
            const produce = async () => {
              const failed: string[] = [];
              for (const f of plan.files) {
                if (stopped) return;
                // Dosyalar sırayla işlenir: bellekte aynı anda tek PDF
                const out = await render(f).catch((err: unknown) => {
                  if (!(err instanceof PdfExportError)) throw err;
                  failed.push(`${f.path}: ${err.message}`);
                  return null;
                });
                if (!out) continue;
                const done = once(archive, 'entry');
                archive.append(Buffer.from(out), { name: f.path, date: f.date });
                await done;
              }
              if (failed.length)
                archive.append(`Dışa aktarılamayan dosyalar:\r\n${failed.join('\r\n')}\r\n`, {
                  name: 'Dışa aktarma hataları.txt',
                });
              if (!stopped) await archive.finalize();
            };
            produce().catch((err: unknown) => {
              request.log.error({ err, ticket: ticket.id }, 'export build failed');
              archive.abort();
              reply.raw.destroy();
            });
            handedOff = true;
            reply.raw.once('close', release);
            return reply
              .header('content-type', 'application/zip')
              .header('content-disposition', contentDisposition(`Dışa aktarılan_${stamp(now)}.zip`))
              .header('cache-control', 'no-store')
              .header('x-content-type-options', 'nosniff')
              .send(archive);
          }

          const plan = await planZip(db, actor, ticket.projectId, body as unknown as ZipRequest);
          await db.$transaction(async (tx) => {
            await audit(tx, {
              projectId: ticket.projectId,
              actorId: ticket.userId,
              action: 'download.zip',
              entityType: 'download_ticket',
              entityId: ticket.id,
              data: { files: plan.files.length, bytes: plan.totalBytes },
            });
            // Dosya etkinliklerinde her dosya "İndirildi" görünür (2.10b)
            await tx.auditLog.createMany({
              data: plan.files.map((f) => ({
                projectId: ticket.projectId,
                actorId: ticket.userId,
                action: 'version.download',
                entityType: 'version',
                entityId: f.versionId,
                data: { zip: ticket.id },
              })),
            });
          });

          const forceZip64 =
            plan.totalBytes >= ZIP32_MAX_BYTES ||
            plan.files.length + plan.emptyDirs.length >= ZIP32_MAX_ENTRIES;
          // Sıkıştırma yok: çizim/model dosyaları zaten sıkışık, CPU ve gecikme kazanılır
          const archive = new ZipArchive({ store: true, forceZip64 });
          let current: Readable | null = null;
          let stopped = false;
          const stop = () => {
            stopped = true;
            current?.destroy();
          };
          request.raw.on('close', stop);
          archive.on('error', (err) => {
            request.log.error({ err, ticket: ticket.id }, 'zip stream failed');
            stop();
          });

          const produce = async () => {
            for (const dir of plan.emptyDirs) archive.append(Buffer.alloc(0), { name: `${dir}/` });
            for (const f of plan.files) {
              if (stopped) return;
              // S3 akışı sırası gelince açılır (aynı anda tek bağlantı)
              current = await storage.stream(f.storageKey);
              if (!current) throw new Error(`S3 nesnesi yok: ${f.storageKey}`);
              const done = once(archive, 'entry');
              archive.append(current, { name: f.path, date: f.date });
              await done;
            }
            if (!stopped) await archive.finalize();
          };
          produce().catch((err: unknown) => {
            request.log.error({ err, ticket: ticket.id }, 'zip build failed');
            // Yarım ZIP istemcide hatalı indirme olarak görünür (Content-Length yok)
            archive.abort();
            reply.raw.destroy();
          });

          return reply
            .header('content-type', 'application/zip')
            .header('content-disposition', contentDisposition(`${plan.baseName}_${stamp(now)}.zip`))
            .header('cache-control', 'no-store')
            .header('x-content-type-options', 'nosniff')
            .send(archive);
        } finally {
          if (!handedOff) release();
        }
      },
    );
  };
}
