import type { Prisma } from '../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;

export interface AuditEntry {
  projectId: string | null;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  data?: Prisma.InputJsonValue;
}

/** İşlem kaydı; değişikliği yapan transaction içinde yazılır. */
export function audit(tx: Tx, entry: AuditEntry) {
  return tx.auditLog.create({ data: entry });
}
