// Konumlar (dilim 2.11c, ADR 0028): proje ayarlarında ağaç düzenleyici; Issue formu ve süzgeç için
// yol etiketli seçenekler.
import {
  LOCATION_PATH_SEPARATOR,
  locationDepth,
  locationPath,
  locationSubtree,
  type Location,
} from '@cde/shared';
import {
  ActionIcon,
  Button,
  Group,
  Modal,
  Select,
  Skeleton,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { useState, type FormEvent } from 'react';
import { useLocations } from '../../api/hooks.js';
import { saveBlob } from '../../api/client.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';

/** Konum seçenekleri: değer kimlik, etiket tam yol ("A Blok > 1. Kat") */
export function locationOptions(items: readonly Location[]) {
  return items.map((l) => ({
    value: l.id,
    label: locationPath(l.id, items).join(LOCATION_PATH_SEPARATOR),
  }));
}

/** Ağacı içe aktarma biçiminde girintili metne çevirir (sekme = 1 düzey) */
export function locationOutline(items: readonly Location[]) {
  return items.map((l) => '\t'.repeat(locationDepth(l.id, items) - 1) + l.name).join('\n');
}

type Editing = { kind: 'add'; parentId: string | null } | { kind: 'edit'; location: Location };

/** Proje ayarlarında konum ağacı (yönetici) */
export function LocationSettings({ projectId }: { projectId: string }) {
  const m = useLocations(projectId);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [importing, setImporting] = useState(false);
  const items = m.query.data?.items ?? [];
  if (m.query.isPending) return <Skeleton h={60} />;
  if (m.query.isError) return <ErrorAlert error={m.query.error} />;

  const siblings = (l: Location) => items.filter((x) => x.parentId === l.parentId);
  const move = (l: Location, delta: number) =>
    m.update.mutate({ id: l.id, position: Math.max(0, l.position + delta) });

  return (
    <Stack gap="xs" aria-label="Konumlar">
      {items.length === 0 ? (
        <Text size="sm" c="dimmed">
          Henüz konum yok.
        </Text>
      ) : (
        <Stack gap={0}>
          {items.map((l) => {
            const sib = siblings(l);
            return (
              <Group
                key={l.id}
                gap="xs"
                wrap="nowrap"
                justify="space-between"
                data-testid={`location-${locationPath(l.id, items).join('/')}`}
                pl={(locationDepth(l.id, items) - 1) * 20}
                py={2}
              >
                <Text size="sm">{l.name}</Text>
                <Group gap={4} wrap="nowrap">
                  <ActionIcon
                    size="xs"
                    variant="subtle"
                    aria-label={`${l.name} yukarı`}
                    disabled={sib[0]?.id === l.id}
                    onClick={() => move(l, -1)}
                  >
                    ↑
                  </ActionIcon>
                  <ActionIcon
                    size="xs"
                    variant="subtle"
                    aria-label={`${l.name} aşağı`}
                    disabled={sib.at(-1)?.id === l.id}
                    onClick={() => move(l, 1)}
                  >
                    ↓
                  </ActionIcon>
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    onClick={() => setEditing({ kind: 'add', parentId: l.id })}
                  >
                    Alt konum
                  </Button>
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    onClick={() => setEditing({ kind: 'edit', location: l })}
                  >
                    Düzenle
                  </Button>
                  <ActionIcon
                    size="xs"
                    variant="subtle"
                    color="red"
                    aria-label={`${l.name} konumunu sil`}
                    onClick={() => m.remove.mutate(l.id)}
                  >
                    ×
                  </ActionIcon>
                </Group>
              </Group>
            );
          })}
        </Stack>
      )}
      <ErrorAlert error={m.remove.error ?? m.update.error} />
      <Group>
        <Button variant="default" onClick={() => setEditing({ kind: 'add', parentId: null })}>
          Konum ekle
        </Button>
        <Button variant="default" onClick={() => setImporting(true)}>
          İçe aktar
        </Button>
        <Button
          variant="subtle"
          disabled={items.length === 0}
          onClick={() =>
            saveBlob(
              new Blob([locationOutline(items) + '\n'], { type: 'text/plain;charset=utf-8' }),
              'konumlar.txt',
            )
          }
        >
          Dışa aktar
        </Button>
      </Group>
      <Modal
        opened={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.kind === 'edit' ? 'Konumu düzenle' : 'Konum ekle'}
      >
        {editing && (
          <LocationForm
            projectId={projectId}
            items={items}
            editing={editing}
            onDone={() => setEditing(null)}
          />
        )}
      </Modal>
      <Modal opened={importing} onClose={() => setImporting(false)} title="Konumları içe aktar">
        <ImportForm projectId={projectId} onDone={() => setImporting(false)} />
      </Modal>
    </Stack>
  );
}

function LocationForm({
  projectId,
  items,
  editing,
  onDone,
}: {
  projectId: string;
  items: readonly Location[];
  editing: Editing;
  onDone: () => void;
}) {
  const m = useLocations(projectId);
  const current = editing.kind === 'edit' ? editing.location : null;
  const [name, setName] = useState(current?.name ?? '');
  const [parentId, setParentId] = useState<string | null>(
    current ? current.parentId : editing.kind === 'add' ? editing.parentId : null,
  );
  // Kendi alt ağacı üst olarak seçilemez
  const blocked = current ? locationSubtree(current.id, items) : new Set<string>();
  const parents = locationOptions(items).filter((o) => !blocked.has(o.value));
  const mutation = current ? m.update : m.create;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (current)
      m.update.mutate(
        {
          id: current.id,
          ...(trimmed !== current.name && { name: trimmed }),
          ...(parentId !== current.parentId && { parentId }),
        },
        { onSuccess: onDone },
      );
    else m.create.mutate({ name: trimmed, parentId }, { onSuccess: onDone });
  };
  return (
    <form onSubmit={submit}>
      <Stack>
        <TextInput
          label="Ad"
          required
          data-autofocus
          value={name}
          onChange={(e) => {
            const value = e.currentTarget.value;
            setName(value);
          }}
        />
        <Select
          label="Üst konum"
          data={parents}
          value={parentId}
          onChange={setParentId}
          searchable
          clearable
          placeholder="Yok (en üst düzey)"
        />
        <ErrorAlert error={mutation.error} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onDone}>
            Vazgeç
          </Button>
          <Button type="submit" loading={mutation.isPending} disabled={!name.trim()}>
            Kaydet
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function ImportForm({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const m = useLocations(projectId);
  const [text, setText] = useState('');
  return (
    <Stack>
      <Text size="sm" c="dimmed">
        Her satıra bir konum yazın; alt konumu sekme ya da iki boşlukla girintileyin veya yolu "A
        Blok {'>'} 1. Kat" biçiminde verin. Var olan konumlar korunur, eksikler eklenir.
      </Text>
      <Textarea
        label="Konumlar"
        rows={10}
        value={text}
        onChange={(e) => {
          const value = e.currentTarget.value;
          setText(value);
        }}
        styles={{ input: { fontFamily: 'monospace' } }}
      />
      <ErrorAlert error={m.importText.error} />
      {m.importText.data && (
        <Text size="sm" data-testid="location-import-result">
          {m.importText.data.created} konum eklendi, {m.importText.data.existing} konum zaten vardı.
        </Text>
      )}
      <Group justify="flex-end">
        <Button variant="default" onClick={onDone}>
          Kapat
        </Button>
        <Button
          loading={m.importText.isPending}
          disabled={!text.trim()}
          onClick={() => m.importText.mutate(text, { onSuccess: () => setText('') })}
        >
          İçe aktar
        </Button>
      </Group>
    </Stack>
  );
}
