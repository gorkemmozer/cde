import {
  canProject,
  grantableToolLevels,
  PRINCIPAL_TYPE_LABELS,
  TOOL_LABELS,
  TOOL_LEVEL_LABELS,
  type PrincipalType,
  type Project,
  type Tool,
} from '@cde/shared';
import { Badge, Button, Group, Select, Skeleton, Stack, Table, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { useOutletContext } from 'react-router';
import {
  useCompanies,
  useMembers,
  useRoles,
  useToolPermissionMutations,
  useToolPermissions,
} from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';

const TYPE_OPTIONS = (Object.keys(PRINCIPAL_TYPE_LABELS) as PrincipalType[]).map((value) => ({
  value,
  label: PRINCIPAL_TYPE_LABELS[value],
}));

/** Proje ayarları (yönetici): araç yetkileri (ADR 0013) */
export function ProjectSettingsPage() {
  const project = useOutletContext<Project>();
  if (!canProject(project, 'member.manage')) {
    return <Text c="dimmed">Proje ayarlarını yalnızca proje yöneticileri görebilir.</Text>;
  }
  return (
    <Stack>
      <Title order={4}>Araç yetkileri</Title>
      <Text size="sm" c="dimmed">
        Yeni üyeler bir aracı yetki verilene kadar görmez. Yetki kişiye, role, şirkete veya tüm
        üyelere verilir; kişinin seviyesi bunların en yükseğidir. Proje yöneticileri her araçta
        yöneticidir.
      </Text>
      <ToolPermissionsPanel projectId={project.id} tool="issues" />
    </Stack>
  );
}

function ToolPermissionsPanel({ projectId, tool }: { projectId: string; tool: Tool }) {
  const panel = useToolPermissions(projectId, tool);
  const m = useToolPermissionMutations(projectId, tool);
  const members = useMembers(projectId);
  const roles = useRoles();
  const companies = useCompanies();
  const levels = grantableToolLevels(tool).map((value) => ({
    value,
    label: TOOL_LEVEL_LABELS[tool][value],
  }));
  const [type, setType] = useState<PrincipalType>('member');
  const [target, setTarget] = useState<string | null>(null);
  const [level, setLevel] = useState<string>(levels[0]?.value ?? '');
  const targets =
    type === 'member'
      ? (members.data ?? [])
          .filter((u) => !u.isAdmin)
          .map((u) => ({ value: u.userId, label: u.name ?? u.username }))
      : type === 'role'
        ? (roles.data ?? []).map((r) => ({ value: r.id, label: r.name }))
        : type === 'company'
          ? (companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))
          : [];
  const principalId = type === 'all' ? 'all' : target;
  const label = (l: string) => (TOOL_LEVEL_LABELS[tool] as Record<string, string>)[l] ?? l;

  return (
    <Stack aria-label={`${TOOL_LABELS[tool]} yetkileri`}>
      <Text fw={600}>{TOOL_LABELS[tool]}</Text>
      <ErrorAlert error={panel.error ?? m.set.error ?? m.remove.error} />
      <Group align="flex-end">
        <Select
          label="Hedef türü"
          aria-label="Araç yetkisi hedef türü"
          data={TYPE_OPTIONS}
          value={type}
          allowDeselect={false}
          onChange={(t) => {
            if (!t) return;
            setType(t as PrincipalType);
            setTarget(null);
          }}
          w={140}
        />
        {type !== 'all' && (
          <Select
            label={PRINCIPAL_TYPE_LABELS[type]}
            aria-label="Araç yetkisi hedefi"
            data={targets}
            value={target}
            onChange={setTarget}
            searchable
            placeholder="Seçin"
            nothingFoundMessage="Bulunamadı"
            w={220}
          />
        )}
        <Select
          label="Seviye"
          aria-label="Araç yetkisi seviyesi"
          data={levels}
          value={level}
          allowDeselect={false}
          onChange={(l) => l && setLevel(l)}
          w={300}
        />
        <Button
          disabled={!principalId}
          loading={m.set.isPending}
          onClick={() => {
            if (!principalId) return;
            m.remove.reset();
            m.set.mutate(
              { principalType: type, principalId, level },
              { onSuccess: () => setTarget(null) },
            );
          }}
        >
          Yetki ver
        </Button>
      </Group>
      {panel.isPending && <Skeleton h={80} />}
      {panel.data && panel.data.rows.length === 0 && (
        <Text c="dimmed" size="sm">
          Yönetici dışında kimsenin bu araçta yetkisi yok.
        </Text>
      )}
      {panel.data && panel.data.rows.length > 0 && (
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Hedef</Table.Th>
              <Table.Th>Seviye</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {panel.data.rows.map((r) => (
              <Table.Tr
                key={`${r.principalType}:${r.principalId}`}
                data-testid={`tool-permission-${r.name}`}
              >
                <Table.Td>
                  <Group gap="xs" wrap="nowrap">
                    <Badge variant="light" color="gray" tt="none">
                      {PRINCIPAL_TYPE_LABELS[r.principalType]}
                    </Badge>
                    <Text size="sm">{r.name}</Text>
                  </Group>
                </Table.Td>
                <Table.Td>
                  <Select
                    aria-label={`${r.name} araç yetkisi`}
                    data={levels}
                    value={r.level}
                    allowDeselect={false}
                    w={300}
                    onChange={(l) => {
                      if (!l || l === r.level) return;
                      m.remove.reset();
                      m.set.mutate({
                        principalType: r.principalType,
                        principalId: r.principalId,
                        level: l,
                      });
                    }}
                  />
                  <Text size="xs" c="dimmed" mt={2}>
                    {label(r.level)}
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Button
                    size="xs"
                    variant="subtle"
                    color="red"
                    aria-label={`${r.name} araç yetkisini kaldır`}
                    onClick={() => {
                      m.set.reset();
                      m.remove.mutate({
                        principalType: r.principalType,
                        principalId: r.principalId,
                      });
                    }}
                  >
                    Kaldır
                  </Button>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
    </Stack>
  );
}
