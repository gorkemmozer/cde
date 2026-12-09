import {
  addMemberSchema,
  canProject,
  type AddMemberInput,
  type FolderLevel,
  type Member,
  type Project,
  type UpdateMemberInput,
} from '@cde/shared';
import {
  Button,
  Group,
  MultiSelect,
  Select,
  Skeleton,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
} from '@mantine/core';
import { useState, type FormEvent } from 'react';
import { useOutletContext } from 'react-router';
import {
  useCompanies,
  useDirectoryMutations,
  useMe,
  useMemberMutations,
  useMembers,
  useRoles,
} from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { FOLDER_LEVEL_OPTIONS } from '../../labels.js';

type Option = { value: string; label: string };

export function MembersPage() {
  const project = useOutletContext<Project>();
  const members = useMembers(project.id);
  const me = useMe();
  const companies = useCompanies();
  const roles = useRoles();
  const m = useMemberMutations(project.id);
  const canManage = canProject(project, 'member.manage');
  const companyOptions: Option[] = (companies.data ?? []).map((c) => ({
    value: c.id,
    label: c.name,
  }));
  const roleOptions: Option[] = (roles.data ?? []).map((r) => ({ value: r.id, label: r.name }));
  // Yalnızca son işlemin hatası gösterilir; her yeni işlem eski hatayı temizler.
  const [actionError, setActionError] = useState<unknown>();
  const act = <T,>(start: () => Promise<T>): Promise<T> => {
    setActionError(undefined);
    return start().catch((e: unknown) => {
      setActionError(e);
      throw e;
    });
  };
  const fireAndForget = (start: () => Promise<unknown>) => void act(start).catch(() => undefined);
  const update = (u: Member, body: UpdateMemberInput) =>
    fireAndForget(() => m.update.mutateAsync({ ...body, userId: u.userId }));

  return (
    <Stack>
      {canManage && (
        <AddMemberForm
          companyOptions={companyOptions}
          roleOptions={roleOptions}
          onAdd={(input) => act(() => m.add.mutateAsync(input))}
          pending={m.add.isPending}
        />
      )}
      {canManage && me.data?.canCreateProjects && <DirectoryForm onError={setActionError} />}
      <ErrorAlert error={members.error ?? actionError} />
      {members.isPending && <Skeleton h={120} />}
      {members.data && (
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Name</Table.Th>
              <Table.Th>Email</Table.Th>
              <Table.Th>Company</Table.Th>
              <Table.Th>Roles</Table.Th>
              <Table.Th>Project admin</Table.Th>
              {canManage && <Table.Th />}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {members.data.map((u) => (
              <Table.Tr key={u.userId} data-testid={`member-${u.username}`}>
                <Table.Td>
                  {u.name ?? u.username}
                  {u.userId === me.data?.id && (
                    <Text span c="dimmed" size="sm">
                      {' '}
                      (you)
                    </Text>
                  )}
                </Table.Td>
                <Table.Td>{u.email}</Table.Td>
                <Table.Td>
                  {canManage ? (
                    <Select
                      aria-label={`${u.username} company`}
                      data={companyOptions}
                      value={u.company?.id ?? null}
                      placeholder="No company"
                      clearable
                      searchable
                      w={180}
                      onChange={(companyId) => update(u, { companyId })}
                    />
                  ) : (
                    (u.company?.name ?? '—')
                  )}
                </Table.Td>
                <Table.Td>
                  {canManage ? (
                    <MultiSelect
                      aria-label={`${u.username} rolleri`}
                      data={roleOptions}
                      value={u.roles.map((r) => r.id)}
                      placeholder={u.roles.length ? undefined : 'No roles'}
                      searchable
                      w={240}
                      onChange={(roleIds) => update(u, { roleIds })}
                    />
                  ) : (
                    u.roles.map((r) => r.name).join(', ') || '—'
                  )}
                </Table.Td>
                <Table.Td>
                  {canManage ? (
                    <Switch
                      aria-label={`${u.username} project admin`}
                      checked={u.isAdmin}
                      onChange={(e) => {
                        const isAdmin = e.currentTarget.checked;
                        update(u, { isAdmin });
                      }}
                    />
                  ) : u.isAdmin ? (
                    'Evet'
                  ) : (
                    '—'
                  )}
                </Table.Td>
                {canManage && (
                  <Table.Td>
                    <Button
                      size="xs"
                      variant="subtle"
                      color="red"
                      onClick={() => {
                        if (window.confirm(`Remove ${u.name ?? u.username} from the project?`))
                          fireAndForget(() => m.remove.mutateAsync(u.userId));
                      }}
                    >
                      Remove
                    </Button>
                  </Table.Td>
                )}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
    </Stack>
  );
}

function AddMemberForm({
  companyOptions,
  roleOptions,
  onAdd,
  pending,
}: {
  companyOptions: Option[];
  roleOptions: Option[];
  onAdd: (input: AddMemberInput) => Promise<unknown>;
  pending: boolean;
}) {
  const [email, setEmail] = useState('');
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [roleIds, setRoleIds] = useState<string[]>([]);
  // ADR 0010: yeni üye yetki verilene kadar hiçbir klasörü görmez; kök seviyesi kolaylıktır
  const [rootLevel, setRootLevel] = useState<FolderLevel>('none');
  const [isAdmin, setIsAdmin] = useState(false);
  const [error, setError] = useState<string>();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = addMemberSchema.safeParse({
      email,
      isAdmin,
      companyId,
      roleIds,
      ...(rootLevel !== 'none' && !isAdmin && { rootLevel }),
    });
    if (!parsed.success) return setError('Enter a valid email address');
    setError(undefined);
    await onAdd(parsed.data)
      .then(() => {
        setEmail('');
        setRoleIds([]);
      })
      .catch(() => undefined); // hata mesajı listede gösterilir
  };

  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <Group align="flex-end">
        <TextInput
          label="Email"
          aria-label="Member email"
          value={email}
          error={error}
          onChange={(e) => setEmail(e.currentTarget.value)}
          w={240}
        />
        <Select
          label="Company"
          aria-label="New member company"
          data={companyOptions}
          value={companyId}
          onChange={setCompanyId}
          placeholder="Not selected"
          clearable
          searchable
          w={180}
        />
        <MultiSelect
          label="Roles"
          aria-label="New member roles"
          data={roleOptions}
          value={roleIds}
          onChange={setRoleIds}
          searchable
          w={220}
        />
        <Select
          label="Root folder permission"
          aria-label="Root folder permission"
          data={FOLDER_LEVEL_OPTIONS}
          value={isAdmin ? 'manage' : rootLevel}
          disabled={isAdmin}
          allowDeselect={false}
          onChange={(l) => l && setRootLevel(l as FolderLevel)}
          w={180}
        />
        <Switch
          label="Project admin"
          checked={isAdmin}
          onChange={(e) => {
            const checked = e.currentTarget.checked;
            setIsAdmin(checked);
          }}
          mb={8}
        />
        <Button type="submit" loading={pending}>
          Add member
        </Button>
      </Group>
    </form>
  );
}

/** Kurum listelerine şirket/rol ekleme (proje açabilenler; kurum yönetimi Faz 4'te) */
function DirectoryForm({ onError }: { onError: (e: unknown) => void }) {
  const d = useDirectoryMutations();
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const add = (mutate: (n: string) => Promise<unknown>, name: string, reset: () => void) => {
    if (!name.trim()) return;
    onError(undefined);
    mutate(name.trim()).then(reset, onError);
  };
  return (
    <Group align="flex-end">
      <TextInput
        label="New company"
        value={company}
        onChange={(e) => setCompany(e.currentTarget.value)}
        w={200}
      />
      <Button
        variant="default"
        loading={d.addCompany.isPending}
        onClick={() => add(d.addCompany.mutateAsync, company, () => setCompany(''))}
      >
        Add company
      </Button>
      <TextInput
        label="New role"
        value={role}
        onChange={(e) => setRole(e.currentTarget.value)}
        w={200}
      />
      <Button
        variant="default"
        loading={d.addRole.isPending}
        onClick={() => add(d.addRole.mutateAsync, role, () => setRole(''))}
      >
        Add role
      </Button>
    </Group>
  );
}
