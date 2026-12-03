import {
  COMPARE_COLORS,
  createPdfCompare,
  type CompareMode,
  type CompareState,
  type PdfCompare,
} from '@cde/viewer2d';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';
import {
  Anchor,
  Box,
  Button,
  Checkbox,
  Group,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  Title,
} from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import {
  useDocumentVersions,
  useProjectSearch,
  useVersionInfo,
  useViewUrl,
} from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';

const pageOptions = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ value: String(i + 1), label: `Sayfa ${i + 1}` }));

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
            if (!res.ok) throw new Error(`PDF indirilemedi (HTTP ${res.status})`);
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
    <Stack gap="xs" h="calc(100vh - 90px)">
      <Group justify="space-between">
        <Group gap="sm">
          <Anchor component={Link} to={`/projects/${projectId}/pdf/${versionId}`} size="sm">
            ← Görüntüleyici
          </Anchor>
          <Title order={4}>Karşılaştır</Title>
          <Text size="sm" c="dimmed" data-testid="compare-status">
            {loadError ? 'Yüklenemedi' : ready ? 'Hazır' : 'Yükleniyor…'}
          </Text>
        </Group>
        <Group gap="xs">
          <SegmentedControl
            size="xs"
            aria-label="Karşılaştırma görünümü"
            data={[
              { value: 'overlay', label: 'Üst üste' },
              { value: 'side', label: 'Yan yana' },
            ]}
            value={state?.mode ?? 'overlay'}
            onChange={(m) => cmp?.setMode(m as CompareMode)}
          />
          <Button size="xs" variant="default" onClick={() => cmp?.zoom(1 / 1.25)}>
            −
          </Button>
          <Button size="xs" variant="default" onClick={() => cmp?.zoom(1.25)}>
            +
          </Button>
          <Button size="xs" variant="default" onClick={() => cmp?.fit()}>
            Sığdır
          </Button>
        </Group>
      </Group>
      <ErrorAlert error={a.error ?? b.error ?? urlA.error ?? urlB.error ?? loadError} />
      {a.data && !bId && versions.data && (
        <Text size="sm" c="dimmed">
          Bu dosyanın başka sürümü yok; karşılaştırmak için başka bir PDF seçin.
        </Text>
      )}
      <Group gap="md" align="flex-end" wrap="wrap">
        <Paper withBorder p={6} data-testid="compare-a">
          <Group gap="xs" align="flex-end">
            <Swatch color={COMPARE_COLORS.a} label="A" />
            <Text size="sm" fw={600}>
              {a.data ? `${a.data.document.name} v${a.data.version.number}` : '…'}
            </Text>
            <Select
              size="xs"
              aria-label="A sayfası"
              data={pageOptions(counts.a)}
              value={String(pa)}
              onChange={(v) => v && set({ pa: v })}
              allowDeselect={false}
              w={110}
            />
          </Group>
        </Paper>
        <Paper withBorder p={6} data-testid="compare-b">
          <Group gap="xs" align="flex-end">
            <Swatch color={COMPARE_COLORS.b} label="B" />
            <Select
              size="xs"
              aria-label="B sürümü"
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
              aria-label="B sayfası"
              data={pageOptions(counts.b)}
              value={String(pb)}
              onChange={(v) => v && set({ pb: v })}
              allowDeselect={false}
              w={110}
            />
            <Select
              size="xs"
              aria-label="Başka PDF"
              placeholder="Başka PDF ara…"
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
              nothingFoundMessage="Bulunamadı"
              w={220}
            />
          </Group>
        </Paper>
        {overlay && (
          <Group gap="sm" align="center">
            <Switch
              size="xs"
              label="Renkler"
              checked={layers.colors}
              onChange={(e) => cmp?.setLayers({ colors: e.currentTarget.checked })}
            />
            <Checkbox
              size="xs"
              label="A"
              aria-label="A görünür"
              checked={layers.a}
              onChange={(e) => cmp?.setLayers({ a: e.currentTarget.checked })}
            />
            <Checkbox
              size="xs"
              label="B"
              aria-label="B görünür"
              checked={layers.b}
              onChange={(e) => cmp?.setLayers({ b: e.currentTarget.checked })}
            />
            <Button
              size="xs"
              variant={state?.aligning ? 'filled' : 'default'}
              onClick={() => cmp?.setAligning(!state?.aligning)}
            >
              {state?.aligning ? 'Hizalamayı bitir' : 'Hizala'}
            </Button>
            {state && (state.offset.dx !== 0 || state.offset.dy !== 0) && (
              <Button size="xs" variant="subtle" onClick={() => cmp?.setOffset({ dx: 0, dy: 0 })}>
                Hizalamayı sıfırla
              </Button>
            )}
          </Group>
        )}
      </Group>
      {state?.aligning && (
        <Text size="xs" c="dimmed">
          B'yi sürükleyerek A ile hizalayın; kaydırma sayfa noktası olarak tutulur.
        </Text>
      )}
      <Box
        ref={containerRef}
        pos="relative"
        style={{ flex: 1, minHeight: 300, overflow: 'hidden', borderRadius: 4 }}
        data-testid="compare-view"
      />
    </Stack>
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
