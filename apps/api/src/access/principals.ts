import { ALL_MEMBERS, type PrincipalType } from '@cde/shared';
import type { Prisma, PrismaClient } from '@cde/db';
import { HttpError } from '../http/errors.js';

type Db = PrismaClient | Prisma.TransactionClient;
export const displayName = (u: { name: string | null; username: string }) => u.name ?? u.username;

/** Yetki/katılımcı hedeflerinin görünen adları; projede olmayan kişinin adı dönmez */
export async function principalNames(
  db: Db,
  projectId: string,
  entries: readonly { principalType: PrincipalType; principalId: string }[],
): Promise<(type: PrincipalType, id: string) => string | undefined> {
  const ids = (t: PrincipalType) =>
    entries.filter((e) => e.principalType === t).map((e) => e.principalId);
  const [members, roles, companies] = await Promise.all([
    db.projectMember.findMany({
      where: { projectId, userId: { in: ids('member') } },
      select: { user: { select: { id: true, name: true, username: true } } },
    }),
    db.role.findMany({ where: { id: { in: ids('role') } }, select: { id: true, name: true } }),
    db.company.findMany({
      where: { id: { in: ids('company') } },
      select: { id: true, name: true },
    }),
  ]);
  const names = new Map<string, string>([
    [`all:${ALL_MEMBERS}`, 'All members'],
    ...members.map((m) => [`member:${m.user.id}`, displayName(m.user)] as const),
    ...roles.map((r) => [`role:${r.id}`, r.name] as const),
    ...companies.map((c) => [`company:${c.id}`, c.name] as const),
  ]);
  return (type, id) => names.get(`${type}:${id}`);
}

/** Hedef projede/kurumda var mı (kişi projenin üyesi olmalı) */
export async function assertPrincipal(db: Db, projectId: string, type: PrincipalType, id: string) {
  const exists =
    type === 'all' ||
    (type === 'member' &&
      !!(await db.projectMember.findUnique({
        where: { projectId_userId: { projectId, userId: id } },
      }))) ||
    (type === 'role' && !!(await db.role.findUnique({ where: { id } }))) ||
    (type === 'company' && !!(await db.company.findUnique({ where: { id } })));
  if (!exists) throw new HttpError(400, 'invalid_principal', 'Permission target not found');
}
