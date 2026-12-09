import { createProjectSchema } from '@cde/shared';
import { Button, Group, Modal, Stack, Textarea, TextInput } from '@mantine/core';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useCreateProject } from '../api/hooks.js';
import { ErrorAlert } from '../components/ErrorAlert.js';

export function CreateProjectModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const [values, setValues] = useState({ name: '', code: '', description: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useCreateProject();
  const navigate = useNavigate();

  const close = () => {
    setValues({ name: '', code: '', description: '' });
    setErrors({});
    create.reset();
    onClose();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = createProjectSchema.safeParse({
      name: values.name,
      code: values.code,
      ...(values.description.trim() ? { description: values.description } : {}),
    });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    create.mutate(parsed.data, {
      onSuccess: (project) => {
        close();
        void navigate(`/projects/${project.id}`);
      },
    });
  };

  return (
    <Modal opened={opened} onClose={close} title="New project">
      <form onSubmit={submit} noValidate>
        <Stack>
          <TextInput
            label="Project name"
            required
            data-autofocus
            value={values.name}
            error={errors.name}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setValues((v) => ({ ...v, name: value }));
            }}
          />
          <TextInput
            label="Project code"
            classNames={{ input: 'apc-mono' }}
            description="Short and unique, e.g. BLG-01. Used in file names and exports."
            required
            value={values.code}
            error={errors.code}
            onChange={(e) => {
              // Değer güncelleyiciden önce okunur: React güncelleyiciyi olaydan sonra
              // çalıştırabilir ve o anda currentTarget null olur.
              const value = e.currentTarget.value.toUpperCase();
              setValues((v) => ({ ...v, code: value }));
            }}
          />
          <Textarea
            label="Description"
            autosize
            minRows={2}
            value={values.description}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setValues((v) => ({ ...v, description: value }));
            }}
          />
          <ErrorAlert error={create.error} />
          <Group justify="flex-end">
            <Button variant="default" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending}>
              Create project
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
