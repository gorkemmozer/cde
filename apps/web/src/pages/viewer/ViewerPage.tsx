import {
  createViewer3d,
  type CategoryInfo,
  type Selection,
  type Tool,
  type Viewer3d,
} from '@cde/viewer3d';
import fragmentsWorkerUrl from '@thatopen/fragments/worker?url';
import { Checkbox, Loader, Stack, Table, Text } from '@mantine/core';
import { toolAtLeast, type Issue, type PlacementInput } from '@cde/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import {
  useDerivativeUrl,
  useFileIssues,
  useIssueMutations,
  useMyToolLevels,
  useVersionInfo,
} from '../../api/hooks.js';
import { BcfImportModal } from './BcfImportModal.js';
import { Inspector } from '../../components/apc/Inspector.js';
import {
  ViewerCard,
  ViewerDock,
  ViewerHeader,
  ViewerHint,
  type DockItem,
} from '../../components/apc/Viewer.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import type { IconName } from '../../components/Icon.js';
import { CreateIssueModal } from '../project/issues/CreateIssueModal.js';
import { IssueInspector } from '../project/issues/IssueInspector.js';
import { issuePinColor } from '../project/issues/labels.js';
import { ViewerIssueList } from '../project/issues/ViewerIssueList.js';

const TOOLS: { value: Tool; label: string; icon: IconName }[] = [
  { value: 'select', label: 'Select', icon: 'pointer' },
  { value: 'length', label: 'Measure distance', icon: 'ruler' },
  { value: 'area', label: 'Measure area', icon: 'area' },
  { value: 'angle', label: 'Measure angle', icon: 'angle' },
  { value: 'clip', label: 'Section plane', icon: 'section' },
];
const UNIT = { length: 'm', area: 'm²', angle: '°' } as const;
const fmt = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 3 });

declare global {
  interface Window {
    __cdeViewer?: Viewer3d;
  }
}

export function ViewerPage() {
  const { projectId = '', versionId = '' } = useParams();
  const derivative = useDerivativeUrl(versionId, 'fragments');
  const info = useVersionInfo(versionId);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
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
        if (!res.ok) throw new Error(`The model could not be downloaded (HTTP ${res.status})`);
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

  const doc = info.data;
  const dockGroups: DockItem[][] = [
    TOOLS.map((t) => ({
      id: t.value,
      icon: t.icon,
      label: t.label,
      active: tool === t.value && !placing,
      disabled: !ready,
      onClick: () => changeTool(t.value),
    })),
    [
      {
        id: 'categories',
        icon: 'layers',
        label: 'Categories',
        active: categoriesOpen,
        disabled: !ready,
        onClick: () => {
          setCategoriesOpen((o) => !o);
          setListOpen(false);
        },
      },
      {
        id: 'fit',
        icon: 'fit',
        label: 'Fit to view',
        disabled: !ready,
        onClick: () => void v?.fit(),
      },
      {
        id: 'clear',
        icon: 'eraser',
        label: 'Clear measurements and sections',
        disabled: !ready,
        onClick: () => {
          v?.clearMeasurements();
          v?.clearClips();
          setMeasurements([]);
        },
      },
    ],
    [
      ...(fileIssues.data
        ? [
            {
              id: 'issues',
              icon: 'issue' as const,
              label: 'Issues',
              count: placed.length,
              active: listOpen,
              onClick: () => {
                setListOpen((o) => !o);
                setCategoriesOpen(false);
              },
            },
          ]
        : []),
      ...(fileIssues.data?.canCreate && ready
        ? [
            {
              id: 'place',
              icon: 'pin' as const,
              label: 'Add issue',
              active: placing !== null,
              onClick: () => setPlacing((p) => (p ? null : 'new')),
            },
          ]
        : []),
      ...(canImportBcf && ready
        ? [
            {
              id: 'bcf',
              icon: 'upload' as const,
              label: 'Import BCF',
              onClick: () => setBcfOpen(true),
            },
          ]
        : []),
    ],
  ];

  return (
    <div className="apc-viewer-page">
      <ViewerHeader
        back={{
          to: doc
            ? `/projects/${projectId}/folders/${doc.document.folderId}`
            : `/projects/${projectId}`,
          label: 'Back to folder',
        }}
        title={doc?.document.name ?? 'Model'}
        meta={doc ? `v${doc.version.number}` : undefined}
      >
        <span className="apc-viewer-readout" data-testid="viewer-status">
          {status === 'loading'
            ? 'Loading model…'
            : status === 'ready'
              ? 'Model loaded'
              : 'Could not load the model'}
        </span>
      </ViewerHeader>
      <ErrorAlert error={derivative.error ?? loadError ?? issues.update.error} />
      <div className="apc-viewer">
        <div
          ref={containerRef}
          data-testid="viewer-canvas"
          style={{ position: 'absolute', inset: 0 }}
        />
        {status === 'loading' && !derivative.error && (
          <Loader pos="absolute" top="50%" left="50%" aria-label="Loading model" />
        )}
        <ViewerDock label="Viewer tools" groups={dockGroups} />
        {/* Tuvalin üstünde katman: düzeni kaydırmaz (tıklanan nokta yerinde kalır) */}
        {placing && (
          <ViewerHint onCancel={() => setPlacing(null)}>
            Click a surface in the model to place the issue; the current view is saved too
          </ViewerHint>
        )}
        {!placing && tool !== 'select' && (
          <ViewerHint>
            {tool === 'clip'
              ? 'Double-click the model to add a section plane'
              : 'Double-click to add measurement points; they snap to corners and edges'}
          </ViewerHint>
        )}
        {categoriesOpen && (
          <ViewerCard title="Categories" onClose={() => setCategoriesOpen(false)} width={260}>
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
          </ViewerCard>
        )}
        {listOpen && (
          <ViewerIssueList
            issues={placed}
            versionId={versionId}
            onClose={() => setListOpen(false)}
            onPick={(i) => {
              focusIssue(i);
              setOpenIssue(i.id);
            }}
          />
        )}
        {measurements.length > 0 && (
          <div className="apc-viewer-float" style={{ bottom: 12, left: 64 }}>
            <section
              className="apc-viewer-card"
              style={{ position: 'static' }}
              aria-label="Measurements"
            >
              <div className="apc-viewer-card-head">
                <h2>Measurements</h2>
              </div>
              <div className="apc-viewer-card-body" data-testid="measurements">
                {measurements.map((m, i) => (
                  <Text key={i} size="sm" ff="var(--font-mono)">
                    {fmt.format(m.value)} {UNIT[m.kind]}
                  </Text>
                ))}
              </div>
            </section>
          </div>
        )}
        {openIssue ? (
          <IssueInspector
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
        ) : (
          selection && (
            <Inspector
              label="Element properties"
              eyebrow={selection.category}
              title={selection.name ?? '(unnamed)'}
              onClose={() => setSelection(null)}
            >
              <Stack gap="md" data-testid="properties">
                <Text size="xs" c="dimmed" ff="var(--font-mono)">
                  {selection.category} · {selection.guid}
                </Text>
                <PropertyTable title="Attributes" rows={selection.attributes} />
                {selection.groups.map((g, i) => (
                  <PropertyTable key={`${g.name}-${i}`} title={g.name} rows={g.properties} />
                ))}
              </Stack>
            </Inspector>
          )
        )}
      </div>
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
    </div>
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
      <Text size="xs" fw={600} c="dimmed">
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
