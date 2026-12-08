import {
  canProject,
  grantableToolLevels,
  PRINCIPAL_TYPE_LABELS,
  TOOL_LABELS,
  TOOL_LEVEL_LABELS,
  type IssueType,
  type PrincipalType,
  type Project,
  type Tool,
  type ToolPermissions,
} from '@cde/shared';
import {
  Badge,
  Button,
  Group,
  Select,
  Skeleton,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useState } from 'react';
import { useOutletContext } from 'react-router';
import {
  useCompanies,
  useIssueTypeMutations,
  useIssueTypes,
  useMembers,
  useRoles,
  useToolPermissionMutations,
  useToolPermissions,
} from '../../api/hooks.js';
import { RfiSettings } from './rfis/RfiSettings.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { FileAttributeSettings } from './FileAttributes.js';
import { LocationSettings } from './Locations.js';
import { ProjectInfoSettings } from './ProjectInfo.js';
import {
  CustomFieldSettings,
  IssueStatusSettings,
  IssueTemplateSettings,
  RootCauseSettings,
  TypeVisibilityModal,
  TypeFieldsModal,
} from './issues/IssueSettings.js';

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
      <Title order={4}>Proje bilgileri</Title>
      <ProjectInfoSettings key={project.id} project={project} />
      <Title order={4} mt="lg">
        Konumlar
      </Title>
      <Text size="sm" c="dimmed">
        Issue'lar bir konuma bağlanır (ör. A Blok › 1. Kat › Daire 3); süzgeç alt konumları da
        kapsar. Issue ya da RFI'da kullanılan konum silinemez.
      </Text>
      <LocationSettings projectId={project.id} />
      <Title order={4} mt="lg">
        Araç yetkileri
      </Title>
      <Text size="sm" c="dimmed">
        Yeni üyeler bir aracı yetki verilene kadar görmez. Yetki kişiye, role, şirkete veya tüm
        üyelere verilir; kişinin seviyesi bunların en yükseğidir. Proje yöneticileri her araçta
        yöneticidir.
      </Text>
      <ToolPermissionsPanel projectId={project.id} tool="issues" />
      <ToolPermissionsPanel projectId={project.id} tool="rfis" />
      <Title order={4} mt="lg">
        Issue kategorileri ve tipleri
      </Title>
      <IssueTypesSettings projectId={project.id} />
      <Title order={4} mt="lg">
        Issue durumları
      </Title>
      <Text size="sm" c="dimmed">
        Pasif duruma geçilemez; o durumdaki Issue'lar durumunu korur. Taslak, Açık ve Kapalı
        kapatılamaz.
      </Text>
      <IssueStatusSettings projectId={project.id} />
      <Title order={4} mt="lg">
        Kök nedenler
      </Title>
      <RootCauseSettings projectId={project.id} />
      <Title order={4} mt="lg">
        Özel alanlar
      </Title>
      <Text size="sm" c="dimmed">
        Alanlar tiplere "Alanlar" düğmesiyle eklenir. Kullanılan alan silinemez, pasife alınır.
      </Text>
      <CustomFieldSettings projectId={project.id} />
      <Title order={4} mt="lg">
        Dosya öznitelikleri
      </Title>
      <Text size="sm" c="dimmed">
        Öznitelikler klasörlere "Öznitelikler" düğmesiyle eklenir; değer girilmiş öznitelik
        silinemez.
      </Text>
      <FileAttributeSettings projectId={project.id} />
      <Title order={4} mt="lg">
        Issue şablonları
      </Title>
      <Text size="sm" c="dimmed">
        Etkin şablonlar "Yeni Issue"da seçilir ve alanları doldurur; kişi yalnızca görebildiği
        tiplerin şablonlarını görür.
      </Text>
      <IssueTemplateSettings projectId={project.id} />
      <Title order={4} mt="lg">
        RFI
      </Title>
      <RfiSettings projectId={project.id} />
    </Stack>
  );
}

function IssueTypesSettings({ projectId }: { projectId: string }) {
  const types = useIssueTypes(projectId);
  const m = useIssueTypeMutations(projectId);
  const [category, setCategory] = useState('');
  const [typeName, setTypeName] = useState<Record<string, string>>({});
  const [fieldsOf, setFieldsOf] = useState<IssueType | null>(null);
  return (
    <Stack aria-label="Issue tipleri">
      <TypeFieldsModal projectId={projectId} type={fieldsOf} onClose={() => setFieldsOf(null)} />
      <ErrorAlert error={types.error ?? m.addCategory.error ?? m.addType.error ?? m.update.error} />
      {types.isPending && <Skeleton h={80} />}
      {types.data?.map((c) => (
        <Stack key={c.id} gap={4} data-testid={`issue-category-${c.name}`}>
          <Group>
            <Text fw={600}>{c.name}</Text>
            <Switch
              size="xs"
              aria-label={`${c.name} kategorisi etkin`}
              checked={c.active}
              onChange={(e) => {
                const active = e.currentTarget.checked;
                m.update.mutate({ kind: 'category', id: c.id, active });
              }}
            />
          </Group>
          <Group gap="xs" ml="md">
            {c.types.map((t) => (
              <Group key={t.id} gap={2}>
                <Switch
                  size="xs"
                  label={t.name}
                  aria-label={`${t.name} tipi etkin`}
                  checked={t.active}
                  onChange={(e) => {
                    const active = e.currentTarget.checked;
                    m.update.mutate({ kind: 'type', id: t.id, active });
                  }}
                />
                <Button
                  size="compact-xs"
                  variant="subtle"
                  aria-label={`${t.name} alanları`}
                  onClick={() => setFieldsOf(t)}
                >
                  Alanlar
                </Button>
              </Group>
            ))}
            <TextInput
              size="xs"
              aria-label={`${c.name} için yeni tip`}
              placeholder="Yeni tip"
              value={typeName[c.id] ?? ''}
              onChange={(e) => {
                const value = e.currentTarget.value;
                setTypeName((old) => ({ ...old, [c.id]: value }));
              }}
              w={160}
            />
            <Button
              size="compact-xs"
              variant="default"
              disabled={!typeName[c.id]?.trim()}
              onClick={() =>
                m.addType.mutate(
                  { categoryId: c.id, name: (typeName[c.id] ?? '').trim() },
                  { onSuccess: () => setTypeName((old) => ({ ...old, [c.id]: '' })) },
                )
              }
            >
              Tip ekle
            </Button>
          </Group>
        </Stack>
      ))}
      <Group>
        <TextInput
          aria-label="Yeni kategori"
          placeholder="Yeni kategori"
          value={category}
          onChange={(e) => {
            const value = e.currentTarget.value;
            setCategory(value);
          }}
          w={220}
        />
        <Button
          variant="default"
          disabled={!category.trim()}
          loading={m.addCategory.isPending}
          onClick={() =>
            m.addCategory.mutate(category.trim(), { onSuccess: () => setCategory('') })
          }
        >
          Kategori ekle
        </Button>
      </Group>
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
    label: (TOOL_LEVEL_LABELS[tool] as Record<string, string>)[value] ?? value,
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
  /** Tip görünürlüğü düzenlenen satır (yalnızca Issues, 2.6b) */
  const [visibilityOf, setVisibilityOf] = useState<ToolPermissions['rows'][number] | null>(null);
  const label = (l: string) => (TOOL_LEVEL_LABELS[tool] as Record<string, string>)[l] ?? l;

  return (
    <Stack component="section" aria-label={`${TOOL_LABELS[tool]} yetkileri`}>
      <Text fw={600}>{TOOL_LABELS[tool]}</Text>
      {tool === 'issues' && (
        <TypeVisibilityModal
          projectId={projectId}
          target={visibilityOf}
          pending={m.set.isPending}
          onClose={() => setVisibilityOf(null)}
          onSave={(issueTypes) => {
            if (!visibilityOf) return;
            m.set.mutate(
              {
                principalType: visibilityOf.principalType,
                principalId: visibilityOf.principalId,
                level: visibilityOf.level,
                issueTypes,
              },
              { onSuccess: () => setVisibilityOf(null) },
            );
          }}
        />
      )}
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
              {tool === 'issues' && <Table.Th>Görünen tipler</Table.Th>}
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
                {tool === 'issues' && (
                  <Table.Td>
                    <Button
                      size="compact-xs"
                      variant="default"
                      aria-label={`${r.name} görünen tipler`}
                      onClick={() => setVisibilityOf(r)}
                    >
                      {r.issueTypes === null ? 'Tüm tipler' : `${r.issueTypes.length} tip`}
                    </Button>
                  </Table.Td>
                )}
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
