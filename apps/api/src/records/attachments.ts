// Kayıt ekleri (Issue 2.3, RFI 3.1c): eke erişim kaydın aracına göre o aracın kurallarıyla.
// Görünmeyen kaydın eki 404; görünen ama ek ekleyemeyen 403.
import { canAttachRfi, canRecord, rfiRoles, toolAtLeast, type Tool } from '@cde/shared';
import type { Prisma, PrismaClient } from '@cde/db';
import type { Actor } from '../access/access.js';
import { forbidden, notFound } from '../http/errors.js';
import { loadVisibleIssue } from '../issues/service.js';
import { loadVisibleRfi } from '../rfis/service.js';

type Db = PrismaClient | Prisma.TransactionClient;

export interface AttachmentAccess {
  recordId: string;
  projectId: string;
  tool: Tool;
  /** Ek ekleyebilir (ve kendi ekini silebilir) */
  canAdd: boolean;
  /** Herkesin ekini silebilir */
  canManage: boolean;
}

/** Kaydı görebilene erişim bilgisi; görünmüyorsa (ya da beklenen araç değilse) 404 */
export async function attachmentAccess(
  db: Db,
  actor: Actor,
  recordId: string,
  expectedTool?: Tool,
): Promise<AttachmentAccess> {
  const rec = await db.record.findUnique({ where: { id: recordId }, select: { tool: true } });
  if (!rec || (expectedTool && rec.tool !== expectedTool)) throw notFound('Record');
  if (rec.tool === 'rfis') {
    const v = await loadVisibleRfi(db, actor, recordId);
    return {
      recordId,
      projectId: v.row.projectId,
      tool: 'rfis',
      canAdd: canAttachRfi(v.state, v.subject, v.level),
      canManage: rfiRoles(v.state, v.subject, v.level).has('manager'),
    };
  }
  const v = await loadVisibleIssue(db, actor, recordId);
  return {
    recordId,
    projectId: v.row.projectId,
    tool: 'issues',
    canAdd: canRecord(v.level, v.state, v.subject, 'edit'),
    canManage: toolAtLeast('issues', v.level, 'manage'),
  };
}

/** Ek ekleme hedefi (yükleme başlarken ve tamamlanırken yeniden denetlenir) */
export async function requireAttachmentTarget(
  db: Db,
  actor: Actor,
  recordId: string,
  expectedTool?: Tool,
) {
  const access = await attachmentAccess(db, actor, recordId, expectedTool);
  if (!access.canAdd) throw forbidden();
  return access;
}
