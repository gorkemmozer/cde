import {
  atLeast,
  FOLDER_LEVEL_LABELS,
  PRINCIPAL_TYPE_LABELS,
  type FolderLevel,
  type FolderPermissionRow,
  type PrincipalType,
} from '@cde/shared';
import { Badge, Button, Drawer, Group, Select, Skeleton, Stack, Table, Text } from '@mantine/core';
import { useState } from 'react';
import {
  useCompanies,
  useFolderPermissionMutations,
  useFolderPermissions,
  useMembers,
  useRoles,
} from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { FOLDER_LEVEL_OPTIONS } from '../../labels.js';

type Grantable = Exclude<FolderLevel, 'none'>;
const GRANTABLE = FOLDER_LEVEL_OPTIONS.filter((o) => o.value !== 'none');
/** Devralınan seviyenin altı seçilemez (ADR 0010 §3) */
const levelOptions = (min: FolderLevel | null) =>
  GRANTABLE.filter((o) => atLeast(o.value, min ?? 'none'));
const TYPE_OPTIONS = (Object.keys(PRINCIPAL_TYPE_LABELS) as PrincipalType[]).map((value) => ({
  value,
  label: PRINCIPAL_TYPE_LABELS[value],
}));

/** Klasörün "Yetkiler" paneli: kişi/rol/şirket/tüm üyeler için seviye verir (ADR 0010) */
export function FolderPermissionsDrawer({
  projectId,
  folderId,
  onClose,
}: {
  projectId: string;
  folderId: string | null;
  onClose: () => void;
}) {
  const panel = useFolderPermissions(folderId);
  const m = useFolderPermissionMutations(folderId ?? '');
  const error = panel.error ?? m.set.error ?? m.remove.error;

  return (
    <Drawer
      opened={folderId !== null}
      onClose={onClose}
      position="right"
      size="xl"
      title={panel.data ? `Yetkiler: ${panel.data.folder.name}` : 'Yetkiler'}
    >
      <Stack>
        <Text size="sm" c="dimmed">
          Yetki bu klasöre ve tüm alt klasörlerine uygulanır; alt klasörde yalnızca yükseltilebilir.
          Proje yöneticileri her klasörde &quot;Yönet&quot; yetkisine sahiptir.
        </Text>
        <ErrorAlert error={error} />
        {folderId && (
          <AddPermission
            projectId={projectId}
            rows={panel.data?.rows ?? []}
            pending={m.set.isPending}
            onAdd={(input) => {
              m.remove.reset();
              return m.set.mutateAsync(input);
            }}
          />
        )}
        {panel.isPending && <Skeleton h={120} />}
        {panel.data && panel.data.rows.length === 0 && (
          <Text c="dimmed">Bu klasörde yönetici dışında kimsenin yetkisi yok.</Text>
        )}
        {panel.data && panel.data.rows.length > 0 && (
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Hedef</Table.Th>
                <Table.Th>Yetki</Table.Th>
                <Table.Th>Kaynak</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {panel.data.rows.map((r) => (
                <PermissionRow
                  key={`${r.principalType}:${r.principalId}`}
                  row={r}
                  onLevel={(level) => {
                    m.remove.reset();
                    m.set.mutate({
                      principalType: r.principalType,
                      principalId: r.principalId,
                      level,
                    });
                  }}
                  onRemove={() => {
                    m.set.reset();
                    m.remove.mutate({ principalType: r.principalType, principalId: r.principalId });
                  }}
                />
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Stack>
    </Drawer>
  );
}

function PermissionRow({
  row,
  onLevel,
  onRemove,
}: {
  row: FolderPermissionRow;
  onLevel: (level: Grantable) => void;
  onRemove: () => void;
}) {
  return (
    <Table.Tr data-testid={`permission-${row.name}`}>
      <Table.Td>
        <Group gap="xs" wrap="nowrap">
          <Badge variant="light" color="gray" tt="none">
            {PRINCIPAL_TYPE_LABELS[row.principalType]}
          </Badge>
          <Text size="sm">{row.name}</Text>
        </Group>
      </Table.Td>
      <Table.Td>
        <Select
          aria-label={`${row.name} yetkisi`}
          data={levelOptions(row.inheritedLevel)}
          value={row.level}
          allowDeselect={false}
          w={190}
          onChange={(l) => l && l !== row.level && onLevel(l as Grantable)}
        />
      </Table.Td>
      <Table.Td>
        <Text size="sm">
          {row.ownLevel && 'Bu klasör'}
          {row.ownLevel && row.inheritedFrom && ' · '}
          {row.inheritedFrom &&
            `Devralındı: ${row.inheritedFrom.name} (${FOLDER_LEVEL_LABELS[row.inheritedLevel ?? 'none']})`}
        </Text>
      </Table.Td>
      <Table.Td>
        {row.ownLevel && (
          <Button
            size="xs"
            variant="subtle"
            color="red"
            aria-label={`${row.name} yetkisini kaldır`}
            onClick={onRemove}
          >
            Kaldır
          </Button>
        )}
      </Table.Td>
    </Table.Tr>
  );
}

function AddPermission({
  projectId,
  rows,
  pending,
  onAdd,
}: {
  projectId: string;
  rows: FolderPermissionRow[];
  pending: boolean;
  onAdd: (input: {
    principalType: PrincipalType;
    principalId: string;
    level: Grantable;
  }) => Promise<unknown>;
}) {
  const members = useMembers(projectId);
  const roles = useRoles();
  const companies = useCompanies();
  const [type, setType] = useState<PrincipalType>('member');
  const [target, setTarget] = useState<string | null>(null);
  const [level, setLevel] = useState<Grantable>('view');

  const targets =
    type === 'member'
      ? (members.data ?? [])
          .filter((u) => !u.isAdmin) // yönetici zaten her yerde "Yönet"
          .map((u) => ({ value: u.userId, label: u.name ?? u.username }))
      : type === 'role'
        ? (roles.data ?? []).map((r) => ({ value: r.id, label: r.name }))
        : type === 'company'
          ? (companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))
          : [];
  const principalId = type === 'all' ? 'all' : target;
  const existing = rows.find((r) => r.principalType === type && r.principalId === principalId);
  const options = levelOptions(existing?.inheritedLevel ?? null);

  return (
    <Group align="flex-end">
      <Select
        label="Hedef türü"
        aria-label="Yetki hedef türü"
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
          aria-label="Yetki hedefi"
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
        label="Yetki"
        aria-label="Verilecek yetki"
        data={options}
        value={options.some((o) => o.value === level) ? level : (options[0]?.value ?? null)}
        allowDeselect={false}
        onChange={(l) => l && setLevel(l as Grantable)}
        w={190}
      />
      <Button
        disabled={!principalId}
        loading={pending}
        onClick={() => {
          const chosen = options.some((o) => o.value === level) ? level : options[0]?.value;
          if (principalId && chosen)
            void onAdd({ principalType: type, principalId, level: chosen as Grantable })
              .then(() => setTarget(null))
              .catch(() => undefined); // hata panelde gösterilir
        }}
      >
        Yetki ver
      </Button>
    </Group>
  );
}
