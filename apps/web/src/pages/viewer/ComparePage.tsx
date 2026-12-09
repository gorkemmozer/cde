import {
  COMPARE_COLORS,
  createPdfCompare,
  type CompareMode,
  type CompareState,
  type PdfCompare,
} from '@cde/viewer2d';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';
import {
  Box,
  Button,
  Checkbox,
  Group,
  SegmentedControl,
  Select,
  Switch,
  Text,
} from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import {
  useDocumentVersions,
  useProjectSearch,
  useVersionInfo,
  useViewUrl,
} from '../../api/hooks.js';
import { ViewerHeader, ViewerHint } from '../../components/apc/Viewer.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { Icon } from '../../components/Icon.js';

const pageOptions = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ value: String(i + 1), label: `Page ${i + 1}` }));

/**
 * İki PDF'i karşılaştırma (dilim 2.9; Forma: Compare Files). A: açık sürüm; B: varsayılan olarak
 * aynı dosyanın önceki sürümü, başka sürüm/sayfa ya da projedeki başka PDF seçilebilir. Adres:
 * `/projects/:projectId/compare/:versionId?b=&pa=&pb=`.
 */
export function ComparePage() {
  const { projectId = '', versionId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const a = useVersionInfo(versionId);
  const versions = useDocumentVersions(a.data?.document.id ?? null);
  const pa = Number(params.get('pa') ?? 1);
  const pb = Number(params.get('pb') ?? 1);
  // Varsayılan B: A'dan bir önceki sürüm, yoksa sonraki
  const defaultB = (() => {
    const list = versions.data?.versions ?? [];
    const n = a.data?.version.number ?? 0;
    return (
      list.find((v) => v.number === n - 1)?.id ?? list.find((v) => v.number === n + 1)?.id ?? null
    );
  })();
  const bId = params.get('b') ?? defaultB;
  const b = useVersionInfo(bId);
  const urlA = useViewUrl(versionId);
  const urlB = useViewUrl(bId);
  // Birden çok anahtar tek çağrıda: react-router'da art arda setParams birbirini ezer (§5.33)
  const set = (values: Record<string, string | null>) =>
    setParams(
      (old) => {
        const next = new URLSearchParams(old);
        for (const [key, value] of Object.entries(values)) {
          if (value === null) next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );

  const containerRef = useRef<HTMLDivElement>(null);
  const compareRef = useRef<PdfCompare | null>(null);
  const [state, setState] = useState<CompareState | null>(null);
  const [counts, setCounts] = useState({ a: 0, b: 0 });
  const [loadError, setLoadError] = useState<unknown>(null);
  /** Açılmış belge çifti (adresler); güncel çiftle eşleşince hazır */
  const [loaded, setLoaded] = useState<string | null>(null);
  const [otherQuery, setOtherQuery] = useState('');
  const others = useProjectSearch(projectId, { q: otherQuery, type: 'pdf' });

  // Belgeler değişince (A ya da B adresi) karşılaştırma yeniden kurulur
  const aUrl = urlA.data?.url;
  const bUrl = urlB.data?.url;
  const pair = aUrl && bUrl ? `${versionId}|${bId}` : null;
  const ready = pair !== null && loaded === pair;
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !aUrl || !bUrl) return;
    const cmp = createPdfCompare(el, { workerSrc: pdfWorkerUrl, onChange: setState });
    compareRef.current = cmp;
    let cancelled = false;
    void (async () => {
      try {
        const [da, db] = await Promise.all(
          [aUrl, bUrl].map(async (u) => {
            const res = await fetch(u);
            if (!res.ok) throw new Error(`The PDF could not be downloaded (HTTP ${res.status})`);
            return res.arrayBuffer();
          }),
        );
        if (cancelled || !da || !db) return;
        await cmp.open({ data: da, page: pa }, { data: db, page: pb });
        if (cancelled) return;
        setCounts(cmp.pageCounts());
        setState(cmp.state());
        setLoaded(`${versionId}|${bId}`);
      } catch (err) {
        if (!cancelled) setLoadError(err);
      }
    })();
    return () => {
      cancelled = true;
      cmp.dispose();
      compareRef.current = null;
    };
    // Sayfa değişimi ayrı etkide (yeniden indirmeden); adresler yenilenince yeniden kurulur
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aUrl, bUrl]);
  useEffect(() => {
    if (ready) void compareRef.current?.setPages(pa, pb);
  }, [pa, pb, ready]);

  const cmp = compareRef.current;
  const layers = state?.layers ?? { a: true, b: true, colors: true };
  const overlay = (state?.mode ?? 'overlay') === 'overlay';
  const otherFile = b.data && a.data && b.data.document.id !== a.data.document.id;
  const versionOptions = [
    ...(versions.data?.versions ?? []).map((v) => ({
      value: v.id,
      label: `v${v.number}${v.id === versionId ? ' (A)' : ''}`,
    })),
    ...(otherFile && b.data
      ? [{ value: b.data.version.id, label: `${b.data.document.name} v${b.data.version.number}` }]
      : []),
  ];

  return (
    <div className="apc-viewer-page">
      <ViewerHeader
        back={{ to: `/projects/${projectId}/pdf/${versionId}`, label: 'Back to viewer' }}
        title="Compare"
        meta={
          <span data-testid="compare-status">
            {loadError ? 'Could not load' : ready ? 'Ready' : 'Loading…'}
          </span>
        }
      >
        <SegmentedControl
          size="xs"
          aria-label="Compare view"
          data={[
            { value: 'overlay', label: 'Overlay' },
            { value: 'side', label: 'Side by side' },
          ]}
          value={state?.mode ?? 'overlay'}
          onChange={(m) => cmp?.setMode(m as CompareMode)}
        />
        <button
          type="button"
          className="apc-iconbtn"
          aria-label="Zoom out"
          onClick={() => cmp?.zoom(1 / 1.25)}
        >
          <Icon name="minus" size={16} />
        </button>
        <button
          type="button"
          className="apc-iconbtn"
          aria-label="Zoom in"
          onClick={() => cmp?.zoom(1.25)}
        >
          <Icon name="plus" size={16} />
        </button>
        <button
          type="button"
          className="apc-iconbtn"
          aria-label="Fit to view"
          onClick={() => cmp?.fit()}
        >
          <Icon name="fit" size={16} />
        </button>
      </ViewerHeader>
      <ErrorAlert error={a.error ?? b.error ?? urlA.error ?? urlB.error ?? loadError} />
      <div className="apc-compare-bar">
        {a.data && !bId && versions.data && (
          <Text size="sm" c="dimmed">
            This file has no other version; choose another PDF to compare with.
          </Text>
        )}
        <div className="apc-compare-side" data-testid="compare-a">
          <Swatch color={COMPARE_COLORS.a} label="A" />
          <Text size="sm" fw={600}>
            {a.data ? `${a.data.document.name} v${a.data.version.number}` : '…'}
          </Text>
          <Select
            size="xs"
            aria-label="Page of A"
            data={pageOptions(counts.a)}
            value={String(pa)}
            onChange={(v) => v && set({ pa: v })}
            allowDeselect={false}
            w={110}
          />
        </div>
        <div className="apc-compare-side" data-testid="compare-b">
          <Swatch color={COMPARE_COLORS.b} label="B" />
          <Select
            size="xs"
            aria-label="Version of B"
            data={versionOptions}
            value={bId}
            onChange={(v) => {
              set({ b: v, pb: null });
            }}
            allowDeselect={false}
            w={220}
          />
          <Select
            size="xs"
            aria-label="Page of B"
            data={pageOptions(counts.b)}
            value={String(pb)}
            onChange={(v) => v && set({ pb: v })}
            allowDeselect={false}
            w={110}
          />
          <Select
            size="xs"
            aria-label="Another PDF"
            placeholder="Search another PDF…"
            searchable
            searchValue={otherQuery}
            onSearchChange={setOtherQuery}
            data={(others.data?.documents ?? []).map((d) => ({
              value: d.document.latestVersion.id,
              label: `${d.document.name} v${d.document.latestVersion.number}`,
            }))}
            value={null}
            onChange={(v) => {
              if (!v) return;
              set({ b: v, pb: null });
              setOtherQuery('');
            }}
            nothingFoundMessage="Nothing found"
            w={220}
          />
        </div>
        {overlay && (
          <div className="apc-compare-side">
            <Switch
              size="xs"
              label="Colours"
              checked={layers.colors}
              onChange={(e) => cmp?.setLayers({ colors: e.currentTarget.checked })}
            />
            <Checkbox
              size="xs"
              label="A"
              aria-label="A visible"
              checked={layers.a}
              onChange={(e) => cmp?.setLayers({ a: e.currentTarget.checked })}
            />
            <Checkbox
              size="xs"
              label="B"
              aria-label="B visible"
              checked={layers.b}
              onChange={(e) => cmp?.setLayers({ b: e.currentTarget.checked })}
            />
            <Button
              size="xs"
              variant={state?.aligning ? 'filled' : 'default'}
              onClick={() => cmp?.setAligning(!state?.aligning)}
            >
              {state?.aligning ? 'Finish aligning' : 'Align'}
            </Button>
            {state && (state.offset.dx !== 0 || state.offset.dy !== 0) && (
              <Button size="xs" variant="subtle" onClick={() => cmp?.setOffset({ dx: 0, dy: 0 })}>
                Reset alignment
              </Button>
            )}
          </div>
        )}
      </div>
      <div className="apc-viewer">
        <div
          ref={containerRef}
          style={{ position: 'absolute', inset: 0 }}
          data-testid="compare-view"
        />
        {state?.aligning && (
          <ViewerHint>Drag B to line it up with A; the offset is kept in page units</ViewerHint>
        )}
      </div>
    </div>
  );
}

function Swatch({ color, label }: { color: string; label: string }) {
  return (
    <Group gap={4} wrap="nowrap">
      <Box w={12} h={12} style={{ background: color, borderRadius: 2 }} />
      <Text size="sm" fw={700}>
        {label}
      </Text>
    </Group>
  );
}
