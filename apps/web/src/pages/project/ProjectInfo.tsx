// Proje bilgileri (dilim 2.11b, ADR 0027): ad, kod, tür, adres, saat dilimi, tarihler, görsel,
// proje genelinde e-posta. Yalnızca değişen alanlar gönderilir.
import {
  datesInOrder,
  PROJECT_IMAGE_MAX_BYTES,
  PROJECT_TYPE_LABELS,
  PROJECT_TYPES,
  timeZoneOptions,
  type Project,
  type ProjectAddress,
  type ProjectType,
  type UpdateProjectInput,
} from '@cde/shared';
import {
  Avatar,
  Button,
  FileButton,
  Group,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { useState } from 'react';
import { useProjectImage, useProjectSettings } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';

const TYPE_OPTIONS = PROJECT_TYPES.map((value) => ({ value, label: PROJECT_TYPE_LABELS[value] }));

/** Proje görseli (başlıkta ve ayarlarda); yoksa kodun baş harfleri */
export function ProjectAvatar({ project, size = 36 }: { project: Project; size?: number }) {
  const image = useProjectImage(project.id, project.imageUpdatedAt);
  return (
    <Avatar
      src={image.data?.url ?? null}
      size={size}
      radius="sm"
      alt={`${project.name} image`}
      data-testid="project-avatar"
    >
      {project.code.slice(0, 2)}
    </Avatar>
  );
}

const field =
  (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const v = e.currentTarget.value;
    set(v);
  };

export function ProjectInfoSettings({ project }: { project: Project }) {
  const m = useProjectSettings(project.id);
  const [name, setName] = useState(project.name);
  const [code, setCode] = useState(project.code);
  const [description, setDescription] = useState(project.description ?? '');
  const [type, setType] = useState<ProjectType | null>(project.type);
  const [address, setAddress] = useState<ProjectAddress>(project.address);
  const [timeZone, setTimeZone] = useState(project.timeZone);
  const [startDate, setStartDate] = useState(project.startDate ?? '');
  const [endDate, setEndDate] = useState(project.endDate ?? '');
  const [imageError, setImageError] = useState<string | null>(null);
  // İyimser: anahtar isteği beklemeden değişir, hata olursa geri döner
  const [emailOn, setEmailOn] = useState(project.emailNotifications);
  const setAddr = (k: keyof ProjectAddress) => (v: string) =>
    setAddress((a) => ({ ...a, [k]: v || null }));

  const changes: UpdateProjectInput = {
    ...(name.trim() !== project.name ? { name: name.trim() } : {}),
    ...(code.trim().toUpperCase() !== project.code ? { code: code.trim() } : {}),
    ...((description.trim() || null) !== project.description
      ? { description: description.trim() || null }
      : {}),
    ...(type !== project.type ? { type } : {}),
    ...(JSON.stringify(address) !== JSON.stringify(project.address) ? { address } : {}),
    ...(timeZone !== project.timeZone ? { timeZone } : {}),
    ...((startDate || null) !== project.startDate ? { startDate: startDate || null } : {}),
    ...((endDate || null) !== project.endDate ? { endDate: endDate || null } : {}),
  };
  const dirty = Object.keys(changes).length > 0;
  const datesOk = datesInOrder(startDate || null, endDate || null);

  return (
    <Stack aria-label="Project details">
      <Group align="flex-start">
        <ProjectAvatar project={project} size={72} />
        <Stack gap={4}>
          <Group gap="xs">
            <FileButton
              accept="image/png,image/jpeg,image/webp"
              onChange={(file) => {
                setImageError(null);
                if (!file) return;
                if (file.size > PROJECT_IMAGE_MAX_BYTES)
                  return setImageError('The image can be at most 2 MB');
                m.uploadImage.mutate(file);
              }}
            >
              {(props) => (
                <Button {...props} size="xs" variant="default" loading={m.uploadImage.isPending}>
                  Upload image
                </Button>
              )}
            </FileButton>
            {project.imageUpdatedAt && (
              <Button
                size="xs"
                variant="subtle"
                color="red"
                loading={m.removeImage.isPending}
                onClick={() => m.removeImage.mutate()}
              >
                Remove image
              </Button>
            )}
          </Group>
          <Text size="xs" c="dimmed">
            PNG, JPEG or WebP; at most 2 MB.
          </Text>
          {imageError && (
            <Text size="xs" c="red">
              {imageError}
            </Text>
          )}
        </Stack>
      </Group>
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <TextInput label="Project name" value={name} onChange={field(setName)} />
        <TextInput label="Project code" value={code} onChange={field(setCode)} />
        <Select
          label="Project type"
          data={TYPE_OPTIONS}
          value={type}
          onChange={(v) => setType((v as ProjectType | null) ?? null)}
          clearable
        />
        <Select
          label="Time zone"
          data={timeZoneOptions()}
          value={timeZone}
          onChange={(v) => v && setTimeZone(v)}
          searchable
          allowDeselect={false}
        />
        <TextInput
          label="Start date"
          type="date"
          value={startDate}
          onChange={field(setStartDate)}
        />
        <TextInput
          label="End date"
          type="date"
          value={endDate}
          onChange={field(setEndDate)}
          error={datesOk ? undefined : "The end date can't be before the start date"}
        />
      </SimpleGrid>
      {/* autosize jsdom'da çöküyor (document.fonts yok); sabit yükseklik */}
      <Textarea label="Description" rows={3} value={description} onChange={field(setDescription)} />
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <TextInput label="Address" value={address.line ?? ''} onChange={field(setAddr('line'))} />
        <TextInput label="City" value={address.city ?? ''} onChange={field(setAddr('city'))} />
        <TextInput
          label="Province / region"
          value={address.region ?? ''}
          onChange={field(setAddr('region'))}
        />
        <TextInput
          label="Postcode"
          value={address.postalCode ?? ''}
          onChange={field(setAddr('postalCode'))}
        />
        <TextInput
          label="Country"
          value={address.country ?? ''}
          onChange={field(setAddr('country'))}
        />
      </SimpleGrid>
      <ErrorAlert error={m.update.error ?? m.uploadImage.error ?? m.removeImage.error} />
      <Group justify="flex-end">
        <Button
          disabled={!dirty || !datesOk || !name.trim()}
          loading={m.update.isPending}
          onClick={() => m.update.mutate(changes)}
        >
          Save project details
        </Button>
      </Group>
      <Switch
        label="Email notifications in this project"
        description="When off, members only get in-app notifications (the bell)."
        checked={emailOn}
        onChange={(e) => {
          const on = e.currentTarget.checked;
          setEmailOn(on);
          m.update.mutate({ emailNotifications: on }, { onError: () => setEmailOn(!on) });
        }}
      />
    </Stack>
  );
}
