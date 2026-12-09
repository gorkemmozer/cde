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
} from '@mantine/core';
import { useState, type ReactNode } from 'react';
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

const SECTIONS = [
  { id: 'project', label: 'Project' },
  { id: 'locations', label: 'Locations' },
  { id: 'tool-permissions', label: 'Tool permissions' },
  { id: 'issues', label: 'Issues' },
  { id: 'file-attributes', label: 'File attributes' },
  { id: 'rfis', label: 'RFIs' },
] as const;

/** Ayar bölümü: başlık, kısa açıklama, içerik */
function SettingsSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} className="apc-settings-section" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="apc-settings-title">
        {title}
      </h2>
      {description && <p className="apc-settings-text">{description}</p>}
      <Stack gap="md">{children}</Stack>
    </section>
  );
}

/** Proje ayarları (yönetici; görünüm U2d): bölümler tek sayfada, üstte bölümlere bağlantılar */
export function ProjectSettingsPage() {
  const project = useOutletContext<Project>();
  if (!canProject(project, 'member.manage')) {
    return <Text c="dimmed">Only project admins can see project settings.</Text>;
  }
  return (
    <Stack gap="xl">
      <nav className="apc-chips" aria-label="Settings sections">
        {SECTIONS.map((s) => (
          <a key={s.id} className="apc-chip" href={`#${s.id}`}>
            {s.label}
          </a>
        ))}
      </nav>
      <SettingsSection id="project" title="Project">
        <ProjectInfoSettings key={project.id} project={project} />
      </SettingsSection>
      <SettingsSection
        id="locations"
        title="Locations"
        description="Issues and RFIs are linked to a location (for example A Blok › 1. Kat › Daire 3); a location filter includes the sub-locations. A location in use cannot be deleted."
      >
        <LocationSettings projectId={project.id} />
      </SettingsSection>
      <SettingsSection
        id="tool-permissions"
        title="Tool permissions"
        description="New members don't see a tool until they are given a level. A level is given to a person, role, company or all members; a person's level is the highest of these. Project admins are admins in every tool."
      >
        <ToolPermissionsPanel projectId={project.id} tool="issues" />
        <ToolPermissionsPanel projectId={project.id} tool="rfis" />
      </SettingsSection>
      <SettingsSection id="issues" title="Issues">
        <Subsection title="Categories and types">
          <IssueTypesSettings projectId={project.id} />
        </Subsection>
        <Subsection
          title="Statuses"
          description="Issues can't move to an inactive status; issues already in it keep it. Draft, Open and Closed can't be turned off."
        >
          <IssueStatusSettings projectId={project.id} />
        </Subsection>
        <Subsection title="Root causes">
          <RootCauseSettings projectId={project.id} />
        </Subsection>
        <Subsection
          title="Custom fields"
          description="Fields are added to types with the Fields button. A field in use can't be deleted; turn it off instead."
        >
          <CustomFieldSettings projectId={project.id} />
        </Subsection>
        <Subsection
          title="Templates"
          description="Active templates can be chosen in Create issue and fill in its fields; people only see templates for the types they can see."
        >
          <IssueTemplateSettings projectId={project.id} />
        </Subsection>
      </SettingsSection>
      <SettingsSection
        id="file-attributes"
        title="File attributes"
        description="Attributes are added to folders from Folder actions › Attributes; an attribute with values can't be deleted."
      >
        <FileAttributeSettings projectId={project.id} />
      </SettingsSection>
      <SettingsSection id="rfis" title="RFIs">
        <RfiSettings projectId={project.id} />
      </SettingsSection>
    </Stack>
  );
}

function Subsection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Stack gap="xs">
      <h3 className="apc-settings-subtitle">{title}</h3>
      {description && <p className="apc-settings-text">{description}</p>}
      {children}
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
    <Stack aria-label="Issue types">
      <TypeFieldsModal projectId={projectId} type={fieldsOf} onClose={() => setFieldsOf(null)} />
      <ErrorAlert error={types.error ?? m.addCategory.error ?? m.addType.error ?? m.update.error} />
      {types.isPending && <Skeleton h={80} />}
      {types.data?.map((c) => (
        <Stack key={c.id} gap={4} data-testid={`issue-category-${c.name}`}>
          <Group>
            <Text fw={600}>{c.name}</Text>
            <Switch
              size="xs"
              aria-label={`${c.name} category active`}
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
                  aria-label={`${t.name} type active`}
                  checked={t.active}
                  onChange={(e) => {
                    const active = e.currentTarget.checked;
                    m.update.mutate({ kind: 'type', id: t.id, active });
                  }}
                />
                <Button
                  size="compact-xs"
                  variant="subtle"
                  aria-label={`${t.name} fields`}
                  onClick={() => setFieldsOf(t)}
                >
                  Fields
                </Button>
              </Group>
            ))}
            <TextInput
              size="xs"
              aria-label={`New type for ${c.name}`}
              placeholder="New type"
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
              Add type
            </Button>
          </Group>
        </Stack>
      ))}
      <Group>
        <TextInput
          aria-label="New category"
          placeholder="New category"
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
          Add category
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
    <Stack component="section" aria-label={`${TOOL_LABELS[tool]} permissions`}>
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
          label="Target type"
          aria-label="Tool permission target type"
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
            aria-label="Tool permission target"
            data={targets}
            value={target}
            onChange={setTarget}
            searchable
            placeholder="Select"
            nothingFoundMessage="Nothing found"
            w={220}
          />
        )}
        <Select
          label="Level"
          aria-label="Tool permission level"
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
          Grant
        </Button>
      </Group>
      {panel.isPending && <Skeleton h={80} />}
      {panel.data && panel.data.rows.length === 0 && (
        <Text c="dimmed" size="sm">
          No one but the admins has access to this tool.
        </Text>
      )}
      {panel.data && panel.data.rows.length > 0 && (
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Target</Table.Th>
              <Table.Th>Level</Table.Th>
              {tool === 'issues' && <Table.Th>Visible types</Table.Th>}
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
                    aria-label={`${r.name} tool level`}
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
                      aria-label={`${r.name} visible types`}
                      onClick={() => setVisibilityOf(r)}
                    >
                      {r.issueTypes === null
                        ? 'All types'
                        : `${r.issueTypes.length} type${r.issueTypes.length === 1 ? '' : 's'}`}
                    </Button>
                  </Table.Td>
                )}
                <Table.Td>
                  <Button
                    size="xs"
                    variant="subtle"
                    color="red"
                    aria-label={`Remove tool permission for ${r.name}`}
                    onClick={() => {
                      m.set.reset();
                      m.remove.mutate({
                        principalType: r.principalType,
                        principalId: r.principalId,
                      });
                    }}
                  >
                    Remove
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
