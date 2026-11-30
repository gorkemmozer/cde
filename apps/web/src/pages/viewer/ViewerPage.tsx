import {
  createViewer3d,
  type CategoryInfo,
  type Selection,
  type Tool,
  type Viewer3d,
} from '@cde/viewer3d';
import fragmentsWorkerUrl from '@thatopen/fragments/worker?url';
import {
  Anchor,
  Box,
  Button,
  Checkbox,
  Group,
  Loader,
  Paper,
  ScrollArea,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useDerivativeUrl } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';

const TOOLS: { value: Tool; label: string }[] = [
  { value: 'select', label: 'Seç' },
  { value: 'length', label: 'Mesafe' },
  { value: 'area', label: 'Alan' },
  { value: 'angle', label: 'Açı' },
  { value: 'clip', label: 'Kesit' },
];
const UNIT = { length: 'm', area: 'm²', angle: '°' } as const;
const fmt = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 });

declare global {
  interface Window {
    __cdeViewer?: Viewer3d;
  }
}

export function ViewerPage() {
  const { projectId = '', versionId = '' } = useParams();
  const derivative = useDerivativeUrl(versionId, 'fragments');
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Viewer3d | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState<unknown>(null);
  const [categories, setCategories] = useState<CategoryInfo[]>([]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [measurements, setMeasurements] = useState<ReturnType<Viewer3d['measurements']>>([]);

  useEffect(() => {
    const url = derivative.data?.url;
    const container = containerRef.current;
    if (!url || !container) return;
    const viewer = createViewer3d(container, {
      workerUrl: fragmentsWorkerUrl,
      onSelect: setSelection,
      onMeasure: () => setMeasurements(viewer.measurements()),
    });
    viewerRef.current = viewer;
    if (import.meta.env.DEV) window.__cdeViewer = viewer;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Model indirilemedi (HTTP ${res.status})`);
        await viewer.loadModel(versionId, await res.arrayBuffer());
        if (cancelled) return;
        setCategories(await viewer.categories());
        setStatus('ready');
      } catch (err) {
        if (!cancelled) {
          setLoadError(err);
          setStatus('error');
        }
      }
    })();
    return () => {
      cancelled = true;
      viewer.dispose();
      viewerRef.current = null;
      if (window.__cdeViewer === viewer) delete window.__cdeViewer;
    };
  }, [derivative.data?.url, versionId]);

  const v = viewerRef.current;
  const changeTool = (next: Tool) => {
    setTool(next);
    v?.setTool(next);
  };
  const toggleCategory = async (name: string, visible: boolean) => {
    // İyimser güncelleme: kutu hemen değişir, görünürlük arkadan uygulanır
    setCategories((list) => list.map((c) => (c.name === name ? { ...c, visible } : c)));
    await v?.setCategoryVisible(name, visible);
  };

  return (
    <Stack gap="xs" h="calc(100vh - 90px)">
      <Group justify="space-between">
        <Group gap="sm">
          <Anchor component={Link} to={`/projects/${projectId}`} size="sm">
            ← Dosyalar
          </Anchor>
          <Title order={4}>3B görüntüleyici</Title>
          <Text size="sm" c="dimmed" data-testid="viewer-status">
            {status === 'loading'
              ? 'Model yükleniyor…'
              : status === 'ready'
                ? 'Model yüklendi'
                : 'Yüklenemedi'}
          </Text>
        </Group>
        <Group gap="xs">
          <SegmentedControl
            size="xs"
            data={TOOLS}
            value={tool}
            onChange={(t) => changeTool(t as Tool)}
            aria-label="Araç"
          />
          <Button size="xs" variant="default" onClick={() => void v?.fit()}>
            Sığdır
          </Button>
          <Button
            size="xs"
            variant="default"
            onClick={() => {
              v?.clearMeasurements();
              v?.clearClips();
              setMeasurements([]);
            }}
          >
            Temizle
          </Button>
        </Group>
      </Group>
      <ErrorAlert error={derivative.error ?? loadError} />
      {tool !== 'select' && (
        <Text size="xs" c="dimmed">
          {tool === 'clip'
            ? 'Kesit düzlemi için modele çift tıklayın.'
            : 'Ölçü noktaları için çift tıklayın; köşe ve kenarlara yapışır.'}
        </Text>
      )}
      <Group align="stretch" gap="xs" style={{ flex: 1, minHeight: 0 }} wrap="nowrap">
        <Paper withBorder w={220} p="xs">
          <Text fw={600} size="sm" mb="xs">
            Kategoriler
          </Text>
          <ScrollArea h="100%" type="auto">
            <Stack gap={4} data-testid="categories">
              {categories.map((c) => (
                <Checkbox
                  key={c.name}
                  size="xs"
                  checked={c.visible}
                  label={`${c.name} (${c.count})`}
                  onChange={(e) => void toggleCategory(c.name, e.currentTarget.checked)}
                />
              ))}
            </Stack>
          </ScrollArea>
        </Paper>
        <Box pos="relative" style={{ flex: 1, minWidth: 0 }}>
          <div
            ref={containerRef}
            data-testid="viewer-canvas"
            style={{ position: 'absolute', inset: 0 }}
          />
          {status === 'loading' && !derivative.error && (
            <Loader pos="absolute" top="50%" left="50%" aria-label="Model yükleniyor" />
          )}
        </Box>
        <Paper withBorder w={300} p="xs" data-testid="properties">
          <ScrollArea h="100%" type="auto">
            {measurements.length > 0 && (
              <Stack gap={2} mb="sm" data-testid="measurements">
                <Text fw={600} size="sm">
                  Ölçüler
                </Text>
                {measurements.map((m, i) => (
                  <Text key={i} size="sm">
                    {fmt.format(m.value)} {UNIT[m.kind]}
                  </Text>
                ))}
              </Stack>
            )}
            {selection ? (
              <Stack gap="xs">
                <div>
                  <Text fw={600}>{selection.name ?? '(adsız)'}</Text>
                  <Text size="xs" c="dimmed">
                    {selection.category} · {selection.guid}
                  </Text>
                </div>
                <PropertyTable title="Öznitelikler" rows={selection.attributes} />
                {selection.groups.map((g, i) => (
                  <PropertyTable key={`${g.name}-${i}`} title={g.name} rows={g.properties} />
                ))}
              </Stack>
            ) : (
              <Text size="sm" c="dimmed">
                Özelliklerini görmek için bir elemana tıklayın.
              </Text>
            )}
          </ScrollArea>
        </Paper>
      </Group>
    </Stack>
  );
}

function PropertyTable({
  title,
  rows,
}: {
  title: string;
  rows: { name: string; value: string }[];
}) {
  if (rows.length === 0) return null;
  return (
    <div>
      <Text size="xs" fw={600} c="dimmed" tt="uppercase">
        {title}
      </Text>
      <Table fz="xs" verticalSpacing={2}>
        <Table.Tbody>
          {rows.map((r, i) => (
            <Table.Tr key={`${r.name}-${i}`}>
              <Table.Td c="dimmed">{r.name}</Table.Td>
              <Table.Td>{r.value}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </div>
  );
}
