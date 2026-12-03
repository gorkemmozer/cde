import {
  cameraFromBcf,
  type BcfImportResult,
  type BcfPreview,
  type BcfTopicPreview,
} from '@cde/shared';
import type { CameraView, Vec3, Viewer3d } from '@cde/viewer3d';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  FileButton,
  Group,
  Modal,
  Select,
  Stack,
  Table,
  Text,
} from '@mantine/core';
import { useState } from 'react';
import { useBcfImport, useIssueConfig } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { toRef, usePrincipalOptions } from '../project/issues/principals.js';

interface Placement {
  point: Vec3;
  camera: CameraView;
  guid: string | null;
}

/** Dosyayı base64'e çevirir (API gövdesi JSON) */
const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(new Error('Dosya okunamadı'));
    r.readAsDataURL(file);
  });

/**
 * Konunun modeldeki yeri (Forma: auto-placement): seçili eleman modelde varsa onun ortası; yoksa
 * BCF kamerasından bakılan görüntünün ortası. Kamera BCF'deki (IFC → görüntüleyici); yoksa o anki.
 */
async function placeTopic(
  viewer: Viewer3d,
  coordinates: number[],
  t: BcfTopicPreview,
): Promise<{ placement: Placement | null; matched: boolean }> {
  const bcfCam = t.camera && cameraFromBcf(t.camera, coordinates);
  const element = t.elementGuid ? await viewer.elementPoint(t.elementGuid) : null;
  if (element) {
    const camera = bcfCam
      ? { position: bcfCam.position, target: element }
      : { ...viewer.getCamera(), target: element };
    return { placement: { point: element, camera, guid: t.elementGuid }, matched: true };
  }
  if (!bcfCam) return { placement: null, matched: false };
  await viewer.setCamera(bcfCam);
  const center = (await viewer.centerPoint()) ?? bcfCam.target;
  return {
    placement: { point: center, camera: { position: bcfCam.position, target: center }, guid: null },
    matched: false,
  };
}

/** BCF içe aktarma sihirbazı (Forma: Import from BCF – dosya, varsayılanlar, gözden geçirme) */
export function BcfImportModal({
  projectId,
  versionId,
  getViewer,
  opened,
  onClose,
}: {
  projectId: string;
  versionId: string;
  /** Açık görüntüleyici (ref; çizimde okunmaz) */
  getViewer: () => Viewer3d | null;
  opened: boolean;
  onClose: () => void;
}) {
  const bcf = useBcfImport(versionId, projectId);
  const config = useIssueConfig(projectId);
  const principals = usePrincipalOptions(projectId);
  const [file, setFile] = useState<string | null>(null);
  const [preview, setPreview] = useState<BcfPreview | null>(null);
  const [placements, setPlacements] = useState<Record<string, Placement | null>>({});
  const [matched, setMatched] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [includeUnplaced, setIncludeUnplaced] = useState(true);
  const [typeId, setTypeId] = useState<string | null>(null);
  const [assignee, setAssignee] = useState<string | null>(null);
  const [result, setResult] = useState<BcfImportResult | null>(null);
  const [error, setError] = useState<unknown>(null);

  const visible = config.data?.visibleTypeIds ?? null;
  const typeOptions = (config.data?.categories ?? [])
    .map((c) => ({
      group: c.name,
      items: c.types
        .filter((t) => t.active && c.active && (!visible || visible.includes(t.id)))
        .map((t) => ({ value: t.id, label: t.name })),
    }))
    .filter((g) => g.items.length > 0);

  const reset = () => {
    setFile(null);
    setPreview(null);
    setPlacements({});
    setMatched({});
    setSelected([]);
    setResult(null);
    setError(null);
    bcf.preview.reset();
    bcf.run.reset();
  };
  const close = () => {
    reset();
    onClose();
  };

  const choose = async (f: File | null) => {
    const viewer = getViewer();
    if (!f || !viewer) return;
    reset();
    try {
      const data = await toBase64(f);
      setFile(data);
      const p = await bcf.preview.mutateAsync(data);
      setPreview(p);
      const coordinates = (await viewer.coordinates()) ?? [0, 0, 0];
      const before = viewer.getCamera();
      const pl: Record<string, Placement | null> = {};
      const mt: Record<string, boolean> = {};
      for (const t of p.topics) {
        if (t.error) continue;
        const r = await placeTopic(viewer, coordinates, t);
        pl[t.guid] = r.placement;
        mt[t.guid] = r.matched;
      }
      await viewer.setCamera(before);
      setPlacements(pl);
      setMatched(mt);
      setSelected(p.topics.filter((t) => !t.error).map((t) => t.guid));
    } catch (err) {
      setError(err);
    }
  };

  const importable = (preview?.topics ?? []).filter(
    (t) => !t.error && selected.includes(t.guid) && (includeUnplaced || matched[t.guid]),
  );
  const needsType = importable.some((t) => !t.existing);

  return (
    <Modal opened={opened} onClose={close} title="BCF'den içe aktar" size="xl">
      <Stack>
        <Text size="sm" c="dimmed">
          BCF 2.1 ya da 3.0 dosyası (en çok 100 konu). Konular bu modeldeki seçili elemana
          yerleştirilir; daha önce dışa aktarılmış ya da alınmış konular güncellenir.
        </Text>
        <Group>
          <FileButton onChange={(f) => void choose(f)} accept=".bcf,.bcfzip,.zip">
            {(props) => (
              <Button {...props} variant="default" loading={bcf.preview.isPending}>
                BCF dosyası seç
              </Button>
            )}
          </FileButton>
        </Group>
        <ErrorAlert error={error ?? bcf.run.error} />
        {preview?.errors.map((e) => (
          <Alert key={e} color="orange">
            {e}
          </Alert>
        ))}
        {preview && preview.topics.length > 0 && !result && (
          <>
            <Table data-testid="bcf-topics">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th />
                  <Table.Th>Başlık</Table.Th>
                  <Table.Th>Durum</Table.Th>
                  <Table.Th>Yerleşim</Table.Th>
                  <Table.Th>İşlem</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {preview.topics.map((t) => (
                  <Table.Tr key={t.guid} data-testid={`bcf-topic-${t.title}`}>
                    <Table.Td>
                      <Checkbox
                        aria-label={`${t.title} içe aktarılsın`}
                        disabled={!!t.error}
                        checked={selected.includes(t.guid)}
                        onChange={(e) => {
                          const on = e.currentTarget.checked;
                          setSelected((s) => (on ? [...s, t.guid] : s.filter((x) => x !== t.guid)));
                        }}
                      />
                    </Table.Td>
                    <Table.Td>{t.title || '—'}</Table.Td>
                    <Table.Td>{t.status === 'closed' ? 'Kapalı' : 'Açık'}</Table.Td>
                    <Table.Td>
                      {t.error
                        ? '—'
                        : matched[t.guid]
                          ? 'Elemana'
                          : placements[t.guid]
                            ? 'Görünüme (eleman yok)'
                            : 'Yerleşimsiz'}
                    </Table.Td>
                    <Table.Td>
                      {t.error ? (
                        <Text size="sm" c="red">
                          {t.error}
                        </Text>
                      ) : t.existing ? (
                        <Badge variant="light" tt="none">
                          #{t.existing.number} güncellenir
                        </Badge>
                      ) : (
                        <Badge variant="light" color="green" tt="none">
                          Yeni
                        </Badge>
                      )}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            <Checkbox
              label="Seçili elemanı modelde bulunmayan konuları da al (görünümün ortasına yerleştirilir)"
              checked={includeUnplaced}
              onChange={(e) => setIncludeUnplaced(e.currentTarget.checked)}
            />
            <Group grow>
              <Select
                label="Yeni Issue'ların tipi"
                aria-label="BCF Issue tipi"
                data={typeOptions}
                value={typeId}
                onChange={setTypeId}
                searchable
                withAsterisk={needsType}
              />
              <Select
                label="Varsayılan atanan"
                aria-label="BCF varsayılan atanan"
                description="E-postası üyeyle eşleşmeyen konulara"
                data={principals}
                value={assignee}
                onChange={setAssignee}
                searchable
                clearable
              />
            </Group>
            <Group justify="flex-end">
              <Button variant="default" onClick={close}>
                Vazgeç
              </Button>
              <Button
                disabled={!file || importable.length === 0 || (needsType && !typeId)}
                loading={bcf.run.isPending}
                onClick={() => {
                  if (!file) return;
                  const chosen = Object.fromEntries(
                    importable.flatMap((t) => {
                      const p = placements[t.guid];
                      return p ? [[t.guid, p]] : [];
                    }),
                  );
                  bcf.run.mutate(
                    {
                      file,
                      typeId,
                      assignee: assignee ? toRef(assignee) : null,
                      placements: chosen,
                      topics: importable.map((t) => t.guid),
                    },
                    { onSuccess: setResult },
                  );
                }}
              >
                İçe aktar ({importable.length})
              </Button>
            </Group>
          </>
        )}
        {result && (
          <Alert color={result.failed.length ? 'orange' : 'green'} data-testid="bcf-result">
            {result.created.length} Issue oluşturuldu, {result.updated.length} güncellendi.
            {result.failed.map((f) => (
              <Text key={f.guid} size="sm">
                {preview?.topics.find((t) => t.guid === f.guid)?.title ?? f.guid}: {f.message}
              </Text>
            ))}
          </Alert>
        )}
        {result && (
          <Group justify="flex-end">
            <Button onClick={close}>Kapat</Button>
          </Group>
        )}
      </Stack>
    </Modal>
  );
}
