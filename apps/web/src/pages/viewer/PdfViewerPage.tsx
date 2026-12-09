import { createPdfViewer, styleForScale, type PdfViewer, type PdfViewerState } from '@cde/viewer2d';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';
import { Button, Loader, NumberInput, TextInput } from '@mantine/core';
import {
  MARKUP_KIND_LABELS,
  markupAnchor,
  markupShapeSchema,
  stampBoxSize,
  stampTextLines,
  type Markup,
  type Issue,
  type PlacementInput,
} from '@cde/shared';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import {
  useFileIssues,
  useIssueMutations,
  useMarkupMutations,
  useMarkups,
  useMe,
  usePlaceStamp,
  useVersionInfo,
  useViewUrl,
} from '../../api/hooks.js';
import { StampModal, type StampPreset } from './markups/StampModal.js';
import {
  ViewerDock,
  ViewerHeader,
  ViewerHint,
  type DockItem,
} from '../../components/apc/Viewer.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { Icon } from '../../components/Icon.js';
import { CreateIssueModal } from '../project/issues/CreateIssueModal.js';
import { IssueInspector } from '../project/issues/IssueInspector.js';
import { issuePinColor } from '../project/issues/labels.js';
import { ViewerIssueList } from '../project/issues/ViewerIssueList.js';
import {
  DEFAULT_MARKUP_FILTER,
  filterMarkups,
  MarkupList,
  type MarkupFilter,
} from './markups/MarkupList.js';
import { MarkupPanel } from './markups/MarkupPanel.js';
import {
  loadMarkupStyle,
  MarkupToolbar,
  saveMarkupStyle,
  type ToolChoice,
} from './markups/MarkupToolbar.js';

declare global {
  interface Window {
    __cdePdf?: PdfViewer;
  }
}

export function PdfViewerPage() {
  const { projectId = '', versionId = '' } = useParams();
  const viewUrl = useViewUrl(versionId);
  const info = useVersionInfo(versionId);
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<PdfViewer | null>(null);
  const [state, setState] = useState<PdfViewerState | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState<string | null>(null);

  // --- Issue pinleri (dilim 2.4a) ---
  const fileIssues = useFileIssues(versionId);
  const issues = useIssueMutations(projectId);
  const [params, setParams] = useSearchParams();
  const openIssue = params.get('issue');
  const setOpenIssue = (id: string | null) => setParams(id ? { issue: id } : {}, { replace: true });
  /** null: kapalı; 'new': yeni Issue için nokta; aksi halde konumu değişecek Issue */
  const [placing, setPlacing] = useState<string | null>(null);
  const [newPlacement, setNewPlacement] = useState<PlacementInput | null>(null);
  const [listOpen, setListOpen] = useState(false);
  // Yalnızca veri değişince yeniden hesaplanır (pinler her çizimde baştan kurulmasın)
  const placed = useMemo(
    () => (fileIssues.data?.items ?? []).filter((i) => i.placement?.kind === 'pdf'),
    [fileIssues.data],
  );
  // --- İşaretlemeler (dilim 2.5a) ---
  const me = useMe();
  const markups = useMarkups(versionId);
  const markupOps = useMarkupMutations(
    versionId,
    me.data ? { id: me.data.id, name: me.data.name ?? me.data.username } : null,
  );
  const [markupsOpen, setMarkupsOpen] = useState(false);
  const [markupTool, setMarkupTool] = useState<ToolChoice>('select');
  const [markupStyle, setMarkupStyle] = useState(loadMarkupStyle);
  const [selectedMarkupId, setSelectedMarkupId] = useState<string | null>(null);
  const markupItems = markups.data?.items;
  const selectedMarkup = markupItems?.find((m) => m.id === selectedMarkupId) ?? null;
  const [markupListOpen, setMarkupListOpen] = useState(false);
  const [markupFilter, setMarkupFilter] = useState<MarkupFilter>(DEFAULT_MARKUP_FILTER);
  const meId = me.data?.id;
  const shownMarkups = useMemo(
    () => filterMarkups(markupItems ?? [], markupFilter, meId),
    [markupItems, markupFilter, meId],
  );
  const [newMarkupIds, setNewMarkupIds] = useState<string[]>([]);
  // --- Damgalar (dilim 2.10e) ---
  const [stampOpen, setStampOpen] = useState(false);
  /** Yerleştirilmeyi bekleyen damga: paftaya tıklanan nokta sol üst köşesi olur */
  const [stampPreset, setStampPreset] = useState<StampPreset | null>(null);
  const placeStamp = usePlaceStamp(versionId);
  /** İşaretlemeden Issue: pin işaretlemenin anlamlı noktasına, işaretleme Issue'ya bağlanır */
  const createIssueFromMarkup = (m: Markup) => {
    const [x, y] = markupAnchor(m.shape);
    setNewMarkupIds([m.id]);
    setNewPlacement({ kind: 'pdf', versionId, page: m.page, x, y });
  };
  /** İşaretlemenin sayfasına gidip ortalar ve seçer */
  const showMarkup = async (id: string) => {
    const m = markupItems?.find((x) => x.id === id);
    const v = viewerRef.current;
    if (!m || !v) return;
    if (markupsOpen) setMarkupTool('select');
    const [x, y] = markupAnchor(m.shape);
    await v.focus({ page: m.page, x, y });
    v.selectMarkup(id);
  };
  const changeStyle = (next: typeof markupStyle) => {
    const prev = markupStyle;
    setMarkupStyle(next);
    saveMarkupStyle(next);
    // Hızlı stil seçimi seçili işaretlemeye de uygulanır (Forma gibi); yalnızca değişen alan,
    // kalınlık/yazı boyutu bugünkü ölçeğe göre sayfa noktasına çevrilerek
    // Damganın stili yerleştirmede belirlenir, sonra değişmez (2.10e)
    if (!selectedMarkup?.can.edit || selectedMarkup.shape.kind === 'stamp') return;
    const scaled = styleForScale(next, viewerRef.current?.state().scale ?? 1);
    const style = { ...selectedMarkup.style };
    if (next.stroke !== prev.stroke) style.stroke = next.stroke;
    if (next.fill !== prev.fill) style.fill = next.fill;
    if (next.width !== prev.width) style.width = scaled.width;
    if (next.fontSize !== prev.fontSize) style.fontSize = scaled.fontSize;
    markupOps.update.mutate({ id: selectedMarkup.id, style });
  };
  const deleteMarkup = (id: string) => {
    setSelectedMarkupId(null);
    markupOps.remove.mutate(id);
  };

  // Görüntüleyici bir kez oluşturulur; güncel geri çağrılar ref'ten okunur
  const callbacks = useRef({
    onPinClick: (_id: string) => {},
    onPlace: (_at: { page: number; x: number; y: number }) => {},
    onMarkupCreate: (_m: { page: number; shape: unknown; style: typeof markupStyle }) => {},
    onMarkupChange: (_id: string, _shape: unknown) => {},
  });
  useEffect(() => {
    callbacks.current = {
      onMarkupCreate: ({ page, shape, style }) => {
        const parsed = markupShapeSchema.safeParse(shape);
        if (!parsed.success) return;
        markupOps.create.mutate({
          tempId: `tmp-${crypto.randomUUID()}`,
          page,
          shape: parsed.data,
          style,
        });
      },
      onMarkupChange: (id, shape) => {
        const parsed = markupShapeSchema.safeParse(shape);
        if (parsed.success) markupOps.update.mutate({ id, shape: parsed.data });
      },
      onPinClick: (id) => setOpenIssue(id),
      onPlace: (at) => {
        if (stampPreset) {
          const page = viewerRef.current?.pageSize();
          if (!page) return;
          const size = stampBoxSize(stampPreset.preview);
          const { templateId, status, comments, legal, style } = stampPreset;
          placeStamp.mutate({
            templateId,
            page: at.page,
            points: [
              [at.x, at.y],
              [at.x + size.width / page.width, at.y + size.height / page.height],
            ],
            status,
            comments,
            legal,
            style,
          });
          setStampPreset(null);
          return;
        }
        const placement: PlacementInput = { kind: 'pdf', versionId, ...at };
        if (placing === 'new') setNewPlacement(placement);
        else if (placing) issues.update.mutate({ id: placing, placement });
        setPlacing(null);
      },
    };
  });
  const focusIssue = (i: Issue) => {
    if (i.placement?.kind === 'pdf') void viewerRef.current?.focus(i.placement);
  };

  useEffect(() => {
    const url = viewUrl.data?.url;
    const container = containerRef.current;
    if (!url || !container) return;
    const viewer = createPdfViewer(container, {
      workerSrc: pdfWorkerUrl,
      onChange: setState,
      onPinClick: (id) => callbacks.current.onPinClick(id),
      onPlace: (at) => callbacks.current.onPlace(at),
      onMarkupCreate: (m) => callbacks.current.onMarkupCreate(m),
      onMarkupChange: (id, shape) => callbacks.current.onMarkupChange(id, shape),
      onMarkupSelect: setSelectedMarkupId,
    });
    viewerRef.current = viewer;
    if (import.meta.env.DEV) window.__cdePdf = viewer;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`The file could not be downloaded (HTTP ${res.status})`);
        await viewer.open(await res.arrayBuffer());
      } catch (err) {
        if (!cancelled) setLoadError(err);
      }
    })();
    return () => {
      cancelled = true;
      viewer.dispose();
      viewerRef.current = null;
      if (window.__cdePdf === viewer) delete window.__cdePdf;
    };
  }, [viewUrl.data?.url]);

  const opened = state !== null;
  useEffect(() => {
    viewerRef.current?.setPins(
      placed.flatMap((i) =>
        i.placement?.kind === 'pdf'
          ? [
              {
                id: i.id,
                page: i.placement.page,
                x: i.placement.x,
                y: i.placement.y,
                label: String(i.number),
                color: issuePinColor(i.status),
                // Başka sürümde konmuş pin soluk (kullanıcı kararı, dilim 2.4)
                dimmed: i.placement.versionId !== versionId,
                title: `Issue #${i.number}: ${i.title}`,
              },
            ]
          : [],
      ),
    );
  }, [placed, opened, versionId]);
  useEffect(
    () => viewerRef.current?.setPlacing(placing !== null || stampPreset !== null),
    [placing, stampPreset, opened],
  );

  useEffect(() => {
    viewerRef.current?.setMarkups(
      shownMarkups.map((m) => ({
        id: m.id,
        page: m.page,
        shape:
          m.shape.kind === 'stamp'
            ? {
                ...m.shape,
                stampView: { lines: stampTextLines(m.shape.stamp), style: m.shape.stamp.style },
              }
            : m.shape,
        style: m.style,
        editable: m.can.edit,
        title: `${MARKUP_KIND_LABELS[m.shape.kind]} – ${m.createdBy.name}`,
      })),
    );
  }, [shownMarkups, opened]);
  // Issue yerleştirilirken işaretleme etkileşimi kapalı; araç çubuğu kapalıyken yalnızca seçim
  useEffect(() => {
    viewerRef.current?.setMarkupTool(
      placing || stampPreset ? null : markupsOpen ? markupTool : 'select',
    );
  }, [placing, stampPreset, markupsOpen, markupTool, opened]);
  useEffect(() => viewerRef.current?.setMarkupStyle(markupStyle), [markupStyle, opened]);
  // Delete/Backspace seçili işaretlemeyi siler (metin alanında yazarken değil)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      if (selectedMarkup?.can.delete && !selectedMarkup.id.startsWith('tmp-')) {
        e.preventDefault();
        deleteMarkup(selectedMarkup.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Sayfa bağlantıyla (?issue=) açıldıysa o pine yalnızca bir kez odaklanılır; sonradan
  // açılan (oluşturulan, tıklanan) Issue görünümü kaydırmaz
  const [linkedIssue] = useState(() => params.get('issue'));
  const focused = useRef(false);
  useEffect(() => {
    if (!opened || !linkedIssue || focused.current) return;
    const target = placed.find((i) => i.id === linkedIssue);
    if (!target) return;
    focused.current = true;
    focusIssue(target);
  });

  const v = viewerRef.current;
  const search = async (e: FormEvent) => {
    e.preventDefault();
    if (!v) return;
    await v.search(query);
    setSearched(query);
  };

  const doc = info.data;
  const dockGroups: DockItem[][] = [
    [
      { id: 'fit', icon: 'fit', label: 'Fit to view', onClick: () => v?.fit(), disabled: !state },
      {
        id: 'rotate',
        icon: 'rotate',
        label: 'Rotate',
        onClick: () => v?.rotate(),
        disabled: !state,
      },
      {
        id: 'compare',
        icon: 'compare',
        label: 'Compare versions',
        onClick: () =>
          void navigate(`/projects/${projectId}/compare/${versionId}?pa=${state?.page ?? 1}`),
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
                setMarkupListOpen(false);
              },
            },
          ]
        : []),
      ...(fileIssues.data?.canCreate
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
    ],
    [
      ...(markups.data
        ? [
            {
              id: 'markups',
              icon: 'layers' as const,
              label: 'Markups',
              count: markups.data.items.length,
              active: markupListOpen,
              onClick: () => {
                setMarkupListOpen((o) => !o);
                setListOpen(false);
              },
            },
          ]
        : []),
      ...(markups.data?.canCreate
        ? [
            {
              id: 'markup',
              icon: 'markup' as const,
              label: 'Markup tools',
              active: markupsOpen,
              onClick: () => setMarkupsOpen((o) => !o),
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
        title={doc?.document.name ?? 'PDF'}
        meta={doc ? `v${doc.version.number}` : undefined}
      >
        {state && (
          <>
            <button
              type="button"
              className="apc-iconbtn"
              aria-label="Previous page"
              disabled={state.page <= 1}
              onClick={() => void v?.goToPage(state.page - 1)}
            >
              <Icon name="chevron-left" size={16} />
            </button>
            <NumberInput
              size="xs"
              w={56}
              min={1}
              max={state.pageCount}
              value={state.page}
              aria-label="Page"
              hideControls
              onChange={(n) => typeof n === 'number' && void v?.goToPage(n)}
            />
            <span className="apc-viewer-readout" data-testid="pdf-page">
              Page {state.page} of {state.pageCount}
            </span>
            <button
              type="button"
              className="apc-iconbtn"
              aria-label="Next page"
              disabled={state.page >= state.pageCount}
              onClick={() => void v?.goToPage(state.page + 1)}
            >
              <Icon name="chevron-right" size={16} />
            </button>
            <button
              type="button"
              className="apc-iconbtn"
              aria-label="Zoom out"
              onClick={() => v?.zoom(1 / 1.25)}
            >
              <Icon name="minus" size={16} />
            </button>
            <span className="apc-viewer-readout" data-testid="pdf-zoom">
              {Math.round(state.scale * 100)}%
            </span>
            <button
              type="button"
              className="apc-iconbtn"
              aria-label="Zoom in"
              onClick={() => v?.zoom(1.25)}
            >
              <Icon name="plus" size={16} />
            </button>
            <form
              onSubmit={(e) => void search(e)}
              style={{ display: 'flex', gap: 6, alignItems: 'center' }}
            >
              <TextInput
                size="xs"
                placeholder="Find in document"
                aria-label="Find in document"
                leftSection={<Icon name="search" size={14} />}
                value={query}
                onChange={(e) => setQuery(e.currentTarget.value)}
                w={180}
              />
              <Button size="xs" variant="default" type="submit">
                Find
              </Button>
              {searched !== null && (
                <span className="apc-viewer-readout" data-testid="pdf-matches">
                  {state.matchCount === 0
                    ? 'No matches'
                    : `${state.matchIndex + 1} of ${state.matchCount}`}
                </span>
              )}
              {state.matchCount > 1 && (
                <Button size="xs" variant="subtle" onClick={() => void v?.nextMatch()}>
                  Next match
                </Button>
              )}
            </form>
          </>
        )}
      </ViewerHeader>
      <ErrorAlert
        error={
          viewUrl.error ??
          loadError ??
          issues.update.error ??
          markupOps.create.error ??
          markupOps.update.error ??
          markupOps.remove.error ??
          placeStamp.error
        }
      />
      <div className="apc-viewer">
        <div
          ref={containerRef}
          data-testid="pdf-canvas"
          style={{ position: 'absolute', inset: 0 }}
        />
        {!state && !loadError && (
          <Loader pos="absolute" top="50%" left="50%" aria-label="Loading PDF" />
        )}
        <ViewerDock label="Viewer tools" groups={dockGroups} />
        {placing && (
          <ViewerHint onCancel={() => setPlacing(null)}>
            Click a point on the sheet to place the issue
          </ViewerHint>
        )}
        {stampPreset && (
          <ViewerHint onCancel={() => setStampPreset(null)}>
            Click the sheet to place the stamp
          </ViewerHint>
        )}
        {markupsOpen && !placing && !stampPreset && (
          <div
            className="apc-viewer-float"
            // Sağ üstte; Issue inspector'ı açıkken onun solunda (sol taraf liste kartlarına ayrılır)
            style={{ top: 12, right: openIssue ? 'calc(var(--inspector-width) + 24px)' : 12 }}
          >
            <MarkupToolbar
              tool={markupTool}
              onTool={setMarkupTool}
              style={markupStyle}
              onStyle={changeStyle}
              {...(markups.data?.canStamp ? { onStamp: () => setStampOpen(true) } : {})}
            />
          </div>
        )}
        {selectedMarkup && (
          <div className="apc-viewer-float" style={{ bottom: 12, left: 64 }}>
            <MarkupPanel
              markup={selectedMarkup}
              pending={markupOps.update.isPending}
              onPublish={(published) =>
                markupOps.update.mutate({ id: selectedMarkup.id, published })
              }
              onDelete={() => deleteMarkup(selectedMarkup.id)}
              onCreateIssue={
                fileIssues.data?.canCreate ? () => createIssueFromMarkup(selectedMarkup) : undefined
              }
              onOpenIssue={setOpenIssue}
            />
          </div>
        )}
        {markupListOpen && (
          <MarkupList
            items={markupItems ?? []}
            filter={markupFilter}
            onFilter={setMarkupFilter}
            meId={meId}
            selectedId={selectedMarkupId}
            onPick={(m) => void showMarkup(m.id)}
            onClose={() => setMarkupListOpen(false)}
          />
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
        {openIssue && (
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
              linkedMarkups: (issueId) =>
                (markupItems ?? [])
                  .filter((m) => m.issue?.id === issueId)
                  .map((m) => ({
                    id: m.id,
                    label: `${MARKUP_KIND_LABELS[m.shape.kind]} · p.${m.page}`,
                  })),
              onShowMarkup: (id) => void showMarkup(id),
            }}
          />
        )}
      </div>
      <StampModal
        projectId={projectId}
        me={me.data?.name ?? me.data?.username ?? ''}
        opened={stampOpen}
        onClose={() => setStampOpen(false)}
        onPlace={(preset) => {
          setStampOpen(false);
          setStampPreset(preset);
          setSelectedMarkupId(null);
        }}
      />
      <CreateIssueModal
        projectId={projectId}
        opened={newPlacement !== null}
        placement={newPlacement}
        markupIds={newMarkupIds}
        onClose={() => {
          setNewPlacement(null);
          setNewMarkupIds([]);
        }}
        onCreated={(issue) => {
          setNewPlacement(null);
          setNewMarkupIds([]);
          setOpenIssue(issue.id);
        }}
      />
    </div>
  );
}
