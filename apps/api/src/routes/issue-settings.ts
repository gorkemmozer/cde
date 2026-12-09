// Issue ayarları (dilim 2.6a): etkin durumlar, kök nedenler ve özel alanlar. Hepsi araç yöneticisi
// (`admin`) ister; okuma (`issue-config`) projedeki her üyeye açıktır (form için gerekir).
import {
  ALWAYS_ACTIVE_STATUSES,
  configNameSchema,
  createCustomFieldSchema,
  createIssueTemplateSchema,
  issueTemplateFieldsSchema,
  updateIssueTemplateSchema,
  type IssueTemplate,
  isListKind,
  issueConfigSchema,
  ISSUE_STATUS_LABELS,
  searchKey,
  setActiveStatusesSchema,
  updateConfigItemSchema,
  updateCustomFieldSchema,
} from '@cde/shared';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '@cde/db';
import { getActor } from '../access/access.js';
import { audit } from '../access/audit.js';
import { HttpError, notFound } from '../http/errors.js';
import { assertPrincipal } from '../access/principals.js';
import {
  assertRootCause,
  customValues,
  ensureIssueConfig,
  loadCustomFields,
  loadIssueConfig,
  mergeCustomValues,
  toTemplate,
  typeFields,
} from '../issues/config.js';
import { issueAccess, requireIssueAdmin } from '../issues/service.js';
import type { UserStore } from './me.js';

type Tx = Prisma.TransactionClient;
type IssueTemplateFields = Omit<IssueTemplate, 'id' | 'name' | 'active'>;
const templateData = issueTemplateFieldsSchema.omit({ typeId: true });

const projectParams = z.object({ projectId: z.uuid() });
const idParams = z.object({ id: z.uuid() });
const nameBody = z.object({ name: configNameSchema });
const conflict = (name: string | undefined) =>
  new HttpError(409, 'conflict', `The name "${name ?? ''}" is already in use`);
const inUse = (what: string) =>
  new HttpError(409, 'in_use', `${what} is in use; it cannot be deleted but can be deactivated`);

export function issueSettingsRoutes({ db, users }: { db: PrismaClient; users: UserStore }) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();
    const configResponse = { 200: issueConfigSchema };
    const created = { 201: issueConfigSchema };

    /** Yönetici denetimi + kurulum; değişiklik bir transaction'da audit ile */
    const admin = async (request: Parameters<typeof getActor>[0], projectId: string) => {
      const actor = await getActor(request, users);
      await requireIssueAdmin(db, actor, projectId);
      await ensureIssueConfig(db, projectId);
      return {
        actor,
        change: <T>(
          action: string,
          entity: { type: string; id: string },
          data: Record<string, unknown>,
          fn: (tx: Tx) => Promise<T>,
        ) =>
          db.$transaction(async (tx) => {
            const out = await fn(tx);
            await audit(tx, {
              projectId,
              actorId: actor.id,
              action,
              entityType: entity.type,
              entityId: entity.id,
              data: data as Prisma.InputJsonObject,
            });
            return out;
          }),
      };
    };

    r.get(
      '/projects/:projectId/issue-config',
      { schema: { params: projectParams, response: configResponse } },
      async (request) => {
        const actor = await getActor(request, users);
        const access = await issueAccess(db, actor, request.params.projectId);
        return loadIssueConfig(db, request.params.projectId, access);
      },
    );

    // --- Durumlar ---

    r.put(
      '/projects/:projectId/issue-statuses',
      {
        schema: { params: projectParams, body: setActiveStatusesSchema, response: configResponse },
      },
      async (request) => {
        const { projectId } = request.params;
        const { change } = await admin(request, projectId);
        const active = [...new Set(request.body.active)];
        const missing = ALWAYS_ACTIVE_STATUSES.filter((s) => !active.includes(s));
        if (missing.length)
          throw new HttpError(
            400,
            'required_status',
            `The ${missing.map((s) => ISSUE_STATUS_LABELS[s]).join(', ')} status cannot be turned off`,
          );
        await change(
          'issue.statuses.update',
          { type: 'project', id: projectId },
          { active },
          (tx) =>
            tx.issueSettings.update({ where: { projectId }, data: { activeStatuses: active } }),
        );
        return loadIssueConfig(db, projectId);
      },
    );

    // --- Kök nedenler ---

    r.post(
      '/projects/:projectId/issue-root-cause-categories',
      { schema: { params: projectParams, body: nameBody, response: created } },
      async (request, reply) => {
        const { projectId } = request.params;
        const { change } = await admin(request, projectId);
        const { name } = request.body;
        const id = randomUUID();
        await change(
          'issue.root_cause_category.create',
          { type: 'issue_root_cause_category', id },
          { name },
          (tx) =>
            tx.issueRootCauseCategory
              .create({ data: { id, projectId, name, nameSearch: searchKey(name) } })
              .catch(() => {
                throw conflict(name);
              }),
        );
        return reply.code(201).send(await loadIssueConfig(db, projectId));
      },
    );

    r.post(
      '/issue-root-cause-categories/:id/causes',
      { schema: { params: idParams, body: nameBody, response: created } },
      async (request, reply) => {
        const cat = await db.issueRootCauseCategory.findUnique({
          where: { id: request.params.id },
        });
        if (!cat) throw notFound('Category');
        const { change } = await admin(request, cat.projectId);
        const { name } = request.body;
        const id = randomUUID();
        await change(
          'issue.root_cause.create',
          { type: 'issue_root_cause', id },
          { name, categoryId: cat.id },
          (tx) =>
            tx.issueRootCause
              .create({ data: { id, categoryId: cat.id, name, nameSearch: searchKey(name) } })
              .catch(() => {
                throw conflict(name);
              }),
        );
        return reply.code(201).send(await loadIssueConfig(db, cat.projectId));
      },
    );

    /** Kök neden ya da kategorisinin projesi */
    const rootCauseProject = async (kind: 'category' | 'cause', id: string) =>
      kind === 'category'
        ? (await db.issueRootCauseCategory.findUnique({ where: { id } }))?.projectId
        : (
            await db.issueRootCause.findUnique({
              where: { id },
              include: { category: { select: { projectId: true } } },
            })
          )?.category.projectId;

    for (const kind of ['category', 'cause'] as const) {
      const path =
        kind === 'category' ? '/issue-root-cause-categories/:id' : '/issue-root-causes/:id';
      const entity = kind === 'category' ? 'issue_root_cause_category' : 'issue_root_cause';
      const label = kind === 'category' ? 'Category' : 'Root cause';

      r.patch(
        path,
        { schema: { params: idParams, body: updateConfigItemSchema, response: configResponse } },
        async (request) => {
          const { id } = request.params;
          const projectId = await rootCauseProject(kind, id);
          if (!projectId) throw notFound(label);
          const { change } = await admin(request, projectId);
          const { name, active } = request.body;
          const data = {
            ...(name !== undefined && { name, nameSearch: searchKey(name) }),
            ...(active !== undefined && { active }),
          };
          await change(
            `issue.root_cause${kind === 'category' ? '_category' : ''}.update`,
            { type: entity, id },
            request.body,
            async (tx) => {
              const update =
                kind === 'category'
                  ? tx.issueRootCauseCategory.update({ where: { id }, data })
                  : tx.issueRootCause.update({ where: { id }, data });
              await update.catch(() => {
                throw conflict(name);
              });
            },
          );
          return loadIssueConfig(db, projectId);
        },
      );

      r.delete(path, { schema: { params: idParams } }, async (request, reply) => {
        const { id } = request.params;
        const projectId = await rootCauseProject(kind, id);
        if (!projectId) throw notFound(label);
        const { change } = await admin(request, projectId);
        await change(
          `issue.root_cause${kind === 'category' ? '_category' : ''}.delete`,
          { type: entity, id },
          {},
          async (tx) => {
            // Kullanılan (silinmiş Issue dahil) kök neden silinmez: geçmiş kayıt bozulmasın
            const used = await tx.issue.count({
              where: kind === 'category' ? { rootCause: { categoryId: id } } : { rootCauseId: id },
            });
            if (used) throw inUse(`The ${label.toLowerCase()}`);
            if (kind === 'category') await tx.issueRootCauseCategory.delete({ where: { id } });
            else await tx.issueRootCause.delete({ where: { id } });
          },
        );
        return reply.code(204).send();
      });
    }

    // --- Özel alanlar ---

    r.post(
      '/projects/:projectId/issue-custom-fields',
      { schema: { params: projectParams, body: createCustomFieldSchema, response: created } },
      async (request, reply) => {
        const { projectId } = request.params;
        const { change } = await admin(request, projectId);
        const { name, kind, options } = request.body;
        const id = randomUUID();
        await change(
          'issue.custom_field.create',
          { type: 'issue_custom_field', id },
          { name, kind },
          (tx) =>
            tx.issueCustomField
              .create({
                data: {
                  id,
                  projectId,
                  name,
                  nameSearch: searchKey(name),
                  kind,
                  options: isListKind(kind) ? options : [],
                },
              })
              .catch(() => {
                throw conflict(name);
              }),
        );
        return reply.code(201).send(await loadIssueConfig(db, projectId));
      },
    );

    r.patch(
      '/issue-custom-fields/:id',
      { schema: { params: idParams, body: updateCustomFieldSchema, response: configResponse } },
      async (request) => {
        const { id } = request.params;
        const field = await db.issueCustomField.findUnique({ where: { id } });
        if (!field) throw notFound('Field');
        const { change } = await admin(request, field.projectId);
        const { name, options, active } = request.body;
        if (options !== undefined) {
          if (!isListKind(field.kind as 'list'))
            throw new HttpError(400, 'invalid_options', 'Only a list field has options');
          if (!options.length)
            throw new HttpError(400, 'invalid_options', 'A list field needs at least one option');
        }
        await change(
          'issue.custom_field.update',
          { type: 'issue_custom_field', id },
          request.body,
          (tx) =>
            tx.issueCustomField
              .update({
                where: { id },
                data: {
                  ...(name !== undefined && { name, nameSearch: searchKey(name) }),
                  ...(options !== undefined && { options }),
                  ...(active !== undefined && { active }),
                },
              })
              .catch(() => {
                throw conflict(name);
              }),
        );
        return loadIssueConfig(db, field.projectId);
      },
    );

    r.delete(
      '/issue-custom-fields/:id',
      { schema: { params: idParams } },
      async (request, reply) => {
        const { id } = request.params;
        const field = await db.issueCustomField.findUnique({ where: { id } });
        if (!field) throw notFound('Field');
        const { change } = await admin(request, field.projectId);
        await change(
          'issue.custom_field.delete',
          { type: 'issue_custom_field', id },
          { name: field.name },
          async (tx) => {
            // Bir tipte kullanılan ya da değeri girilmiş alan silinmez (pasife alınır)
            const types = await tx.issueType.findMany({
              where: { category: { projectId: field.projectId } },
              select: { fields: true },
            });
            if (types.some((t) => typeFields(t.fields).custom.includes(id)))
              throw inUse('The field');
            const issues = await tx.issue.findMany({
              where: { record: { projectId: field.projectId } },
              select: { custom: true },
            });
            if (issues.some((i) => id in customValues(i.custom))) throw inUse('The field');
            await tx.issueCustomField.delete({ where: { id } });
          },
        );
        return reply.code(204).send();
      },
    );

    // --- Şablonlar (2.6b; Forma: Issue Templates) ---

    /** Şablon içeriği: tip bu projede, kök neden etkin, özel alanlar tipte, kişiler projede */
    const checkTemplate = async (tx: Tx, projectId: string, t: IssueTemplateFields) => {
      const type = await tx.issueType.findUnique({
        where: { id: t.typeId },
        include: { category: { select: { projectId: true } } },
      });
      if (!type || type.category.projectId !== projectId)
        throw new HttpError(400, 'invalid_type', 'Issue type not found');
      if (t.rootCauseId) await assertRootCause(tx, projectId, t.rootCauseId);
      mergeCustomValues(
        {},
        t.custom,
        typeFields(type.fields),
        await loadCustomFields(tx, projectId),
      );
      for (const p of [...(t.assignee ? [t.assignee] : []), ...t.watchers])
        await assertPrincipal(tx, projectId, p.principalType, p.principalId);
    };
    const templateRow = ({
      name,
      active,
      typeId,
      ...data
    }: IssueTemplateFields & { name: string; active: boolean }) => ({
      name,
      nameSearch: searchKey(name),
      active,
      typeId,
      // Bilinen alanlar dışındakiler (ör. birleştirmeden gelen `id`) atılır
      data: templateData.parse(data) as Prisma.InputJsonObject,
    });

    r.post(
      '/projects/:projectId/issue-templates',
      { schema: { params: projectParams, body: createIssueTemplateSchema, response: created } },
      async (request, reply) => {
        const { projectId } = request.params;
        const { change } = await admin(request, projectId);
        const id = randomUUID();
        await change(
          'issue.template.create',
          { type: 'issue_template', id },
          { name: request.body.name, typeId: request.body.typeId },
          async (tx) => {
            await checkTemplate(tx, projectId, request.body);
            await tx.issueTemplate
              .create({ data: { id, projectId, ...templateRow(request.body) } })
              .catch(() => {
                throw conflict(request.body.name);
              });
          },
        );
        return reply.code(201).send(await loadIssueConfig(db, projectId));
      },
    );

    r.patch(
      '/issue-templates/:id',
      { schema: { params: idParams, body: updateIssueTemplateSchema, response: configResponse } },
      async (request) => {
        const { id } = request.params;
        const row = await db.issueTemplate.findUnique({ where: { id } });
        if (!row) throw notFound('Template');
        const { change } = await admin(request, row.projectId);
        // Verilen alanlar var olanın üzerine; birleşik içerik yeniden doğrulanır
        const given = Object.fromEntries(
          Object.entries(request.body).filter(([, v]) => v !== undefined),
        ) as Partial<IssueTemplate>;
        const merged: IssueTemplate = { ...toTemplate(row), ...given };
        await change(
          'issue.template.update',
          { type: 'issue_template', id },
          { fields: Object.keys(request.body) },
          async (tx) => {
            await checkTemplate(tx, row.projectId, merged);
            await tx.issueTemplate
              .update({ where: { id }, data: templateRow(merged) })
              .catch(() => {
                throw conflict(merged.name);
              });
          },
        );
        return loadIssueConfig(db, row.projectId);
      },
    );

    r.delete('/issue-templates/:id', { schema: { params: idParams } }, async (request, reply) => {
      const { id } = request.params;
      const row = await db.issueTemplate.findUnique({ where: { id } });
      if (!row) throw notFound('Template');
      const { change } = await admin(request, row.projectId);
      await change(
        'issue.template.delete',
        { type: 'issue_template', id },
        { name: row.name },
        (tx) => tx.issueTemplate.delete({ where: { id } }),
      );
      return reply.code(204).send();
    });
  };
}
