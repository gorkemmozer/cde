// Issue listesi (dilim 2.6c): görünürlük + süzgeç + sıralama; liste ve dışa aktarma ortak kullanır.
import {
  canViewRecord,
  matchIssue,
  sortIssues,
  type Issue,
  type ParsedIssueListQuery,
  type Subject,
} from '@cde/shared';
import type { PrismaClient } from '@cde/db';
import { issueInclude, issueState, toIssues, type IssueAccess, type IssueRow } from './service.js';

/** Kişi (kendisi, rolü veya şirketi üzerinden) atanan mı */
export function isAssignedTo(row: Pick<IssueRow, 'participants'>, s: Subject) {
  return row.participants.some(
    (p) =>
      p.kind === 'assignee' &&
      ((p.principalType === 'member' && p.principalId === s.userId) ||
        (p.principalType === 'role' && s.roleIds.includes(p.principalId)) ||
        (p.principalType === 'company' && p.principalId === s.companyId)),
  );
}

/**
 * Kişinin görebildiği, sorguya uyan Issue'lar (sıralı). Basit süzgeçler veritabanında, kalanı
 * `matchIssue` ile (arayüzle aynı kural). `scan` taranacak en çok kayıt (en yeni numaradan).
 */
export async function listIssues(
  db: PrismaClient,
  access: IssueAccess,
  projectId: string,
  q: ParsedIssueListQuery,
  opts: { scan: number; ids?: string[] | undefined },
): Promise<Issue[]> {
  const types = q.typeId ? [...q.typeIds, q.typeId] : q.typeIds;
  const rows = await db.record.findMany({
    where: {
      projectId,
      tool: 'issues',
      // Seçilenler (dışa aktarma) silinmiş de olabilir; görünürlük kuralı ayrıca denetler
      ...(opts.ids
        ? { id: { in: opts.ids } }
        : { deletedAt: q.deleted === 'true' ? { not: null } : null }),
      ...(q.status.length && { status: { in: q.status } }),
      ...(types.length && { issue: { typeId: { in: types } } }),
    },
    include: issueInclude,
    orderBy: { number: 'desc' },
    take: opts.scan,
  });
  const s = access.subject;
  const visible = rows.filter(
    (row) =>
      canViewRecord(access.level, issueState(row, access), s) &&
      (q.assignedToMe !== 'true' || isAssignedTo(row, s)),
  );
  const ctx = { userId: s.userId, today: new Date().toISOString().slice(0, 10) };
  const items = (await toIssues(db, visible, access)).filter((i) => matchIssue(i, q, ctx));
  return sortIssues(items, q.sort, q.dir ?? (q.sort && q.sort !== 'number' ? 'asc' : 'desc'));
}
