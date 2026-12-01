import type { MeResponse } from '@cde/shared';
import type { AuthUser } from '../auth/auth.js';
import type { UserStore } from '../routes/me.js';
import type { PrismaClient } from './db.js';

export class PrismaUserStore implements UserStore {
  constructor(private readonly prisma: PrismaClient) {}

  async upsertFromAuth(user: AuthUser): Promise<Omit<MeResponse, 'canCreateProjects'>> {
    const profile = {
      username: user.username,
      email: user.email,
      emailVerified: user.emailVerified,
      name: user.name,
    };
    const row = await this.prisma.user.upsert({
      where: { keycloakSub: user.sub },
      create: { keycloakSub: user.sub, ...profile },
      update: { ...profile, lastSeenAt: new Date() },
      select: { id: true, username: true, email: true, name: true },
    });
    return row;
  }
}
