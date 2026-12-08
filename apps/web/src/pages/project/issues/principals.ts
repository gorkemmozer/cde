import type { PrincipalRef } from '@cde/shared';
import { useCompanies, useMembers, useRoles } from '../../../api/hooks.js';

/** Atanan/izleyici seçimi için gruplu seçenekler; değer "tür:kimlik" */
export function usePrincipalOptions(projectId: string) {
  const members = useMembers(projectId);
  const roles = useRoles();
  const companies = useCompanies();
  return [
    {
      group: 'People',
      items: (members.data ?? []).map((m) => ({
        value: `member:${m.userId}`,
        label: m.name ?? m.username,
      })),
    },
    {
      group: 'Roles',
      items: (roles.data ?? []).map((r) => ({ value: `role:${r.id}`, label: r.name })),
    },
    {
      group: 'Companies',
      items: (companies.data ?? []).map((c) => ({ value: `company:${c.id}`, label: c.name })),
    },
  ].filter((g) => g.items.length > 0);
}

export const toRef = (value: string): PrincipalRef => {
  const [principalType, principalId] = value.split(':') as [PrincipalRef['principalType'], string];
  return { principalType, principalId };
};
export const fromRef = (p: PrincipalRef) => `${p.principalType}:${p.principalId}`;
