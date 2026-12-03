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
import { ISSUE_STATUS_LABELS, toolAtLeast, type Issue, type PlacementInput } from '@cde/shared';
import { Badge, UnstyledButton } from '@mantine/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import {
  useDerivativeUrl,
  useFileIssues,
  useIssueMutations,
  useMyToolLevels,
} from '../../api/hooks.js';
import { BcfImportModal } from './BcfImportModal.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { CreateIssueModal } from '../project/issues/CreateIssueModal.js';
import { IssueDrawer } from '../project/issues/IssueDrawer.js';
import { ISSUE_STATUS_COLORS, issuePinColor } from '../project/issues/labels.js';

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

  // --- Issue pinleri (dilim 2.4b) ---
  const fileIssues = useFileIssues(versionId);
  const issues = useIssueMutations(projectId);
  // BCF içe aktarma (2.7): "Sorunları yönet" ve üstü (Forma)
  const levels = useMyToolLevels(projectId);
  const canImportBcf = !!levels.data && toolAtLeast('issues', levels.data.issues, 'manage');
  const [bcfOpen, setBcfOpen] = useState(false);
  const [params, setParams] = useSearchParams();
  const openIssue = params.get('issue');
  const setOpenIssue = (id: string | null) => setParams(id ? { issue: id } : {}, { replace: true });
  /** null: kapalı; 'new': yeni Issue için nokta; aksi halde konumu değişecek Issue */
  const [placing, setPlacing] = useState<string | null>(null);
  const [newPlacement, setNewPlacement] = useState<PlacementInput | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const placed = useMemo(
    () => (fileIssues.data?.items ?? []).filter((i) => i.placement?.kind === 'model'),
    [fileIssues.data],
  );
  const callbacks = useRef({
    onPinClick: (_id: string) => {},
    onPlace: (_p: Omit<Extract<PlacementInput, { kind: 'model' }>, 'kind' | 'versionId'>) => {},
  });
  useEffect(() => {
    callbacks.current = {
      onPinClick: (id) => setOpenIssue(id),
      onPlace: (p) => {
        const placement: PlacementInput = { kind: 'model', versionId, ...p };
        if (placing === 'new') setNewPlacement(placement);
        else if (placing) issues.update.mutate({ id: placing, placement });
        setPlacing(null);
      },
    };
  });
  const focusIssue = (i: Issue) => {
    if (i.placement?.kind === 'model') void viewerRef.current?.setCamera(i.placement.camera);
  };

  useEffect(() => {
    const url = derivative.data?.url;
    const container = containerRef.current;
    if (!url || !container) return;
    const viewer = createViewer3d(container, {
      workerUrl: fragmentsWorkerUrl,
      onSelect: setSelection,
      onMeasure: () => setMeasurements(viewer.measurements()),
      onPinClick: (id) => callbacks.current.onPinClick(id),
      onPlace: (p) => callbacks.current.onPlace(p),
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

  const ready = status === 'ready';
  useEffect(() => {
    if (!ready) return;
    viewerRef.current?.setPins(
      placed.flatMap((i) =>
        i.placement?.kind === 'model'
          ? [
              {
                id: i.id,
                point: i.placement.point,
                label: String(i.number),
                color: issuePinColor(i.status),
                dimmed: i.placement.versionId !== versionId,
                title: `Issue #${i.number}: ${i.title}`,
              },
            ]
          : [],
      ),
    );
  }, [placed, ready, versionId]);
  // Yerleştirme kipinde araç "place"; bitince kullanıcının seçtiği araca döner
  useEffect(() => {
    if (ready) viewerRef.current?.setTool(placing ? 'place' : tool);
  }, [placing, ready, tool]);

  // Bağlantıyla (?issue=) açıldıysa kayıtlı görünüme yalnızca bir kez gidilir
  const [linkedIssue] = useState(() => params.get('issue'));
  const focused = useRef(false);
  useEffect(() => {
    if (!ready || !linkedIssue || focused.current) return;
    const target = placed.find((i) => i.id === linkedIssue);
    if (!target) return;
    focused.current = true;
    focusIssue(target);
  });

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
          {fileIssues.data && (
            <Button
              size="xs"
              variant={listOpen ? 'filled' : 'default'}
              onClick={() => setListOpen((o) => !o)}
            >
              Issues ({placed.length})
            </Button>
          )}
          {fileIssues.data?.canCreate && ready && (
            <Button
              size="xs"
              color={placing ? 'orange' : 'blue'}
              onClick={() => setPlacing((p) => (p ? null : 'new'))}
            >
              {placing ? 'İptal – modelde noktaya tıklayın' : 'Issue ekle'}
            </Button>
          )}
          {canImportBcf && ready && (
            <Button size="xs" variant="default" onClick={() => setBcfOpen(true)}>
              BCF içe aktar
            </Button>
          )}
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
      <ErrorAlert error={derivative.error ?? loadError ?? issues.update.error} />
      {tool !== 'select' && !placing && (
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
          {/* Tuvalin üstünde katman: düzeni kaydırmaz (tıklanan nokta yerinde kalır) */}
          {placing && (
            <Paper
              pos="absolute"
              top={8}
              right={8}
              px="xs"
              py={4}
              shadow="sm"
              style={{ pointerEvents: 'none' }}
            >
              <Text size="xs" c="orange">
                Issue'yu yerleştirmek için modelde bir yüzeye tıklayın; şu anki görünüm de
                kaydedilir.
              </Text>
            </Paper>
          )}
          {status === 'loading' && !derivative.error && (
            <Loader pos="absolute" top="50%" left="50%" aria-label="Model yükleniyor" />
          )}
          {listOpen && (
            <Paper
              pos="absolute"
              top={8}
              left={8}
              w={300}
              shadow="md"
              p="xs"
              withBorder
              aria-label="Bu dosyanın Issue'ları"
            >
              <ScrollArea.Autosize mah={420}>
                <Stack gap={4}>
                  {placed.length === 0 && (
                    <Text size="sm" c="dimmed">
                      Bu modelde Issue yok.
                    </Text>
                  )}
                  {placed.map((i) => (
                    <UnstyledButton
                      key={i.id}
                      data-testid={`file-issue-${i.number}`}
                      onClick={() => {
                        focusIssue(i);
                        setOpenIssue(i.id);
                      }}
                    >
                      <Group gap={6} wrap="nowrap">
                        <Text size="sm" fw={600}>
                          #{i.number}
                        </Text>
                        <Text size="sm" truncate style={{ flex: 1 }}>
                          {i.title}
                        </Text>
                        <Badge
                          size="xs"
                          variant="light"
                          tt="none"
                          color={ISSUE_STATUS_COLORS[i.status]}
                        >
                          {ISSUE_STATUS_LABELS[i.status]}
                        </Badge>
                      </Group>
                      {i.placement && i.placement.versionId !== versionId && (
                        <Text size="xs" c="dimmed">
                          v{i.placement.versionNumber} sürümünde konuldu
                        </Text>
                      )}
                    </UnstyledButton>
                  ))}
                </Stack>
              </ScrollArea.Autosize>
            </Paper>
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
      <BcfImportModal
        projectId={projectId}
        versionId={versionId}
        getViewer={() => viewerRef.current}
        opened={bcfOpen}
        onClose={() => setBcfOpen(false)}
      />
      <CreateIssueModal
        projectId={projectId}
        opened={newPlacement !== null}
        placement={newPlacement}
        onClose={() => setNewPlacement(null)}
        onCreated={(issue) => {
          setNewPlacement(null);
          setOpenIssue(issue.id);
        }}
      />
      <IssueDrawer
        projectId={projectId}
        issueId={openIssue}
        onClose={() => setOpenIssue(null)}
        viewer={{
          versionId,
          onRelocate: (id) => {
            setOpenIssue(null);
            setPlacing(id);
          },
          onFocus: focusIssue,
        }}
      />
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
