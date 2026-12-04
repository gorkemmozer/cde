// Toplu indirme (ZIP) – dilim 2.10c, ADR 0022 (Forma: Download Source Files). İki adım: kimlikli
// istekle tek kullanımlık, 5 dakikalık bilet alınır; tarayıcı bileti gezinmeyle açar (Authorization
// başlığı gönderemez) ve ZIP S3'ten akışla, belleğe alınmadan üretilir. Yetki iki adımda da denetlenir.
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import type { Readable } from 'node:stream';
import {
  createZipDownloadSchema,
  ZIP_TICKET_TTL_SECONDS,
  zipDownloadTicketSchema,
} from '@cde/shared';
import type { PrismaClient } from '@cde/db';
import { ZipArchive } from 'archiver';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getActor } from '../access/access.js';
import { audit } from '../access/audit.js';
import { planZip, type ZipRequest } from '../files/zip.js';
import { notFound } from '../http/errors.js';
import { contentDisposition, type FileStorage } from '../infra/storage.js';
import type { UserStore } from './me.js';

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
}: {
  db: PrismaClient;
  users: UserStore;
  storage: FileStorage;
}) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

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
              userId: actor.id,
              projectId,
              request: request.body satisfies ZipRequest,
              expiresAt: new Date(now.getTime() + ZIP_TICKET_TTL_SECONDS * 1000),
            },
          });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'download.ticket',
            entityType: 'download_ticket',
            entityId: ticket.id,
            data: { files: plan.files.length, bytes: plan.totalBytes },
          });
        });
        return reply.code(201).send({
          path: `/downloads/${token}`,
          fileName: `${plan.baseName}_${stamp(now)}.zip`,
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
        const plan = await planZip(
          db,
          actor,
          ticket.projectId,
          ticket.request as unknown as ZipRequest,
        );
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
      },
    );
  };
}
