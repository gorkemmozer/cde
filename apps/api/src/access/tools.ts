import { toolLevel, type Subject, type Tool, type ToolLevel } from '@cde/shared';
import type { Prisma, PrismaClient } from '@cde/db';

type Db = PrismaClient | Prisma.TransactionClient;

/** Kişinin projedeki araç seviyesi (ADR 0013): girdiler okunur, en yükseği alınır */
export async function loadToolLevel<T extends Tool>(
  db: Db,
  projectId: string,
  tool: T,
  subject: Subject,
): Promise<ToolLevel<T>> {
  const entries = subject.isAdmin
    ? []
    : await db.toolPermission.findMany({
        where: { projectId, tool },
        select: { principalType: true, principalId: true, level: true },
      });
  return toolLevel(tool, entries, subject);
}
