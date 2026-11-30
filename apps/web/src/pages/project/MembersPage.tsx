import { addMemberSchema, can, type Project, type ProjectRole } from '@cde/shared';
import { Button, Group, Select, Skeleton, Stack, Table, Text, TextInput } from '@mantine/core';
import { useState, type FormEvent } from 'react';
import { useOutletContext } from 'react-router';
import { useMe, useMemberMutations, useMembers } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { ROLE_LABELS, ROLE_OPTIONS } from '../../labels.js';

export function MembersPage() {
  const project = useOutletContext<Project>();
  const members = useMembers(project.id);
  const me = useMe();
  const m = useMemberMutations(project.id);
  const canManage = can(project.myRole, 'member.manage');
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

  return (
    <Stack>
      {canManage && (
        <AddMemberForm
          onAdd={(input) => act(() => m.add.mutateAsync(input))}
          pending={m.add.isPending}
        />
      )}
      <ErrorAlert error={members.error ?? actionError} />
      {members.isPending && <Skeleton h={120} />}
      {members.data && (
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Ad</Table.Th>
              <Table.Th>E-posta</Table.Th>
              <Table.Th>Rol</Table.Th>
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
                      (siz)
                    </Text>
                  )}
                </Table.Td>
                <Table.Td>{u.email}</Table.Td>
                <Table.Td>
                  {canManage ? (
                    <Select
                      aria-label={`${u.username} rolü`}
                      data={ROLE_OPTIONS}
                      value={u.role}
                      allowDeselect={false}
                      w={160}
                      onChange={(role) => {
                        if (role)
                          fireAndForget(() =>
                            m.update.mutateAsync({ userId: u.userId, role: role as ProjectRole }),
                          );
                      }}
                    />
                  ) : (
                    ROLE_LABELS[u.role]
                  )}
                </Table.Td>
                {canManage && (
                  <Table.Td>
                    <Button
                      size="xs"
                      variant="subtle"
                      color="red"
                      onClick={() => {
                        if (window.confirm(`${u.name ?? u.username} projeden çıkarılsın mı?`))
                          fireAndForget(() => m.remove.mutateAsync(u.userId));
                      }}
                    >
                      Çıkar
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
  onAdd,
  pending,
}: {
  onAdd: (input: { email: string; role: ProjectRole }) => Promise<unknown>;
  pending: boolean;
}) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ProjectRole>('viewer');
  const [error, setError] = useState<string>();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = addMemberSchema.safeParse({ email, role });
    if (!parsed.success) return setError('Geçerli bir e-posta girin');
    setError(undefined);
    await onAdd(parsed.data)
      .then(() => setEmail(''))
      .catch(() => undefined); // hata mesajı listede gösterilir
  };

  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <Group align="flex-start">
        <TextInput
          placeholder="E-posta"
          aria-label="Üye e-postası"
          value={email}
          error={error}
          onChange={(e) => setEmail(e.currentTarget.value)}
          w={280}
        />
        <Select
          aria-label="Yeni üyenin rolü"
          data={ROLE_OPTIONS}
          value={role}
          allowDeselect={false}
          onChange={(r) => r && setRole(r as ProjectRole)}
          w={160}
        />
        <Button type="submit" loading={pending}>
          Üye ekle
        </Button>
      </Group>
    </form>
  );
}
