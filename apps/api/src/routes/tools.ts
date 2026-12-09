import {
  grantableToolLevels,
  myToolLevelsSchema,
  principalTypeSchema,
  setToolPermissionSchema,
  toolPermissionsSchema,
  toolSchema,
  trCollator,
  type Tool,
  type ToolPermissions,
} from '@cde/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '@cde/db';
import { getActor, requireProjectAccess } from '../access/access.js';
import { audit } from '../access/audit.js';
import { assertPrincipal, principalNames } from '../access/principals.js';
import { loadToolLevel } from '../access/tools.js';
import { HttpError, notFound } from '../http/errors.js';
import type { UserStore } from './me.js';

type Db = PrismaClient | Prisma.TransactionClient;
const TYPE_ORDER = { all: 0, company: 1, role: 2, member: 3 } as const;

async function loadPanel(db: Db, projectId: string, tool: Tool): Promise<ToolPermissions> {
  const entries = await db.toolPermission.findMany({
    where: { projectId, tool },
    select: {
      principalType: true,
      principalId: true,
      level: true,
      allIssueTypes: true,
      issueTypeIds: true,
    },
  });
  const nameOf = await principalNames(db, projectId, entries);
  const rows = entries.flatMap(({ allIssueTypes, issueTypeIds, ...e }) => {
    const name = nameOf(e.principalType, e.principalId);
    // Tipe göre görünürlük yalnızca Issues'ta (2.6b)
    const issueTypes = tool === 'issues' && !allIssueTypes ? issueTypeIds : null;
    return name === undefined ? [] : [{ ...e, name, issueTypes }];
  });
  rows.sort(
    (a, b) =>
      TYPE_ORDER[a.principalType] - TYPE_ORDER[b.principalType] ||
      trCollator.compare(a.name, b.name),
  );
  return { tool, rows };
}

const toolParams = z.object({ projectId: z.uuid(), tool: toolSchema });
const entryParams = toolParams.extend({
  principalType: principalTypeSchema,
  principalId: z.string().min(1).max(64),
});

/** Araç yetkileri (ADR 0013): okuma ve yönetim yalnızca proje yöneticisi; kendi seviyem herkese */
export function toolRoutes(db: PrismaClient, users: UserStore) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.get(
      '/projects/:projectId/tools/me',
      {
        schema: {
          params: z.object({ projectId: z.uuid() }),
          response: { 200: myToolLevelsSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId } = request.params;
        const subject = await requireProjectAccess(db, actor, projectId, 'project.read');
        const [issues, rfis] = await Promise.all([
          loadToolLevel(db, projectId, 'issues', subject),
          loadToolLevel(db, projectId, 'rfis', subject),
        ]);
        return { issues, rfis };
      },
    );

    r.get(
      '/projects/:projectId/tools/:tool/permissions',
      { schema: { params: toolParams, response: { 200: toolPermissionsSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId, tool } = request.params;
        await requireProjectAccess(db, actor, projectId, 'member.manage');
        return loadPanel(db, projectId, tool);
      },
    );

    r.put(
      '/projects/:projectId/tools/:tool/permissions',
      {
        schema: {
          params: toolParams,
          body: setToolPermissionSchema,
          response: { 200: toolPermissionsSchema },
        },
      },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId, tool } = request.params;
        const { principalType, principalId, level, issueTypes } = request.body;
        await requireProjectAccess(db, actor, projectId, 'member.manage');
        if (!(grantableToolLevels(tool) as string[]).includes(level)) {
          throw new HttpError(400, 'invalid_level', 'Invalid permission level for this tool');
        }
        const types = issueTypes ? [...new Set(issueTypes)] : issueTypes;
        if (types) {
          const own = await db.issueType.count({
            where: { id: { in: types }, category: { projectId } },
          });
          if (own !== types.length)
            throw new HttpError(400, 'invalid_type', 'Issue type not found');
        }
        // Verilmezse var olan tip görünürlüğü korunur; yeni girdi tüm tipleri görür
        const visibility =
          types === undefined ? {} : { allIssueTypes: types === null, issueTypeIds: types ?? [] };
        return db.$transaction(async (tx) => {
          await assertPrincipal(tx, projectId, principalType, principalId);
          await tx.toolPermission.upsert({
            where: {
              projectId_tool_principalType_principalId: {
                projectId,
                tool,
                principalType,
                principalId,
              },
            },
            create: { projectId, tool, principalType, principalId, level, ...visibility },
            update: { level, ...visibility },
          });
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'tool.permission.set',
            entityType: 'project',
            entityId: projectId,
            data: {
              tool,
              principalType,
              principalId,
              level,
              ...(types !== undefined && { issueTypes: types }),
            },
          });
          return loadPanel(tx, projectId, tool);
        });
      },
    );

    r.delete(
      '/projects/:projectId/tools/:tool/permissions/:principalType/:principalId',
      { schema: { params: entryParams, response: { 200: toolPermissionsSchema } } },
      async (request) => {
        const actor = await getActor(request, users);
        const { projectId, tool, principalType, principalId } = request.params;
        await requireProjectAccess(db, actor, projectId, 'member.manage');
        return db.$transaction(async (tx) => {
          const { count } = await tx.toolPermission.deleteMany({
            where: { projectId, tool, principalType, principalId },
          });
          if (count === 0) throw notFound('Permission');
          await audit(tx, {
            projectId,
            actorId: actor.id,
            action: 'tool.permission.remove',
            entityType: 'project',
            entityId: projectId,
            data: { tool, principalType, principalId },
          });
          return loadPanel(tx, projectId, tool);
        });
      },
    );
  };
}
