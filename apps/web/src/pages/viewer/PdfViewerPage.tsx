import { createPdfViewer, type PdfViewer, type PdfViewerState } from '@cde/viewer2d';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';
import {
  ActionIcon,
  Anchor,
  Box,
  Button,
  Group,
  Loader,
  NumberInput,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import {
  ISSUE_STATUS_LABELS,
  type Issue,
  type IssueStatus,
  type PlacementInput,
} from '@cde/shared';
import { Badge, Paper, ScrollArea, Stack, UnstyledButton } from '@mantine/core';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useFileIssues, useIssueMutations, useViewUrl } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { CreateIssueModal } from '../project/issues/CreateIssueModal.js';
import { IssueDrawer } from '../project/issues/IssueDrawer.js';
import { ISSUE_STATUS_COLORS } from '../project/issues/labels.js';

/** Pin renkleri (Mantine renk adı → onaltılık; pinler DOM'da tema dışında çizilir) */
const HEX: Record<string, string> = {
  gray: '#868e96',
  blue: '#228be6',
  yellow: '#f59f00',
  cyan: '#15aabf',
  teal: '#12b886',
  violet: '#7950f2',
  red: '#fa5252',
  orange: '#fd7e14',
  green: '#40c057',
};

declare global {
  interface Window {
    __cdePdf?: PdfViewer;
  }
}

export function PdfViewerPage() {
  const { projectId = '', versionId = '' } = useParams();
  const viewUrl = useViewUrl(versionId);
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
    () => (fileIssues.data?.items ?? []).filter((i) => i.placement),
    [fileIssues.data],
  );
  // Görüntüleyici bir kez oluşturulur; güncel geri çağrılar ref'ten okunur
  const callbacks = useRef({
    onPinClick: (_id: string) => {},
    onPlace: (_at: { page: number; x: number; y: number }) => {},
  });
  useEffect(() => {
    callbacks.current = {
      onPinClick: (id) => setOpenIssue(id),
      onPlace: (at) => {
        const placement: PlacementInput = { kind: 'pdf', versionId, ...at };
        if (placing === 'new') setNewPlacement(placement);
        else if (placing) issues.update.mutate({ id: placing, placement });
        setPlacing(null);
      },
    };
  });
  const focusIssue = (i: Issue) => {
    if (i.placement) void viewerRef.current?.focus(i.placement);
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
    });
    viewerRef.current = viewer;
    if (import.meta.env.DEV) window.__cdePdf = viewer;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Dosya indirilemedi (HTTP ${res.status})`);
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
        i.placement
          ? [
              {
                id: i.id,
                page: i.placement.page,
                x: i.placement.x,
                y: i.placement.y,
                label: String(i.number),
                color: HEX[ISSUE_STATUS_COLORS[i.status]] ?? '#228be6',
                // Başka sürümde konmuş pin soluk (kullanıcı kararı, dilim 2.4)
                dimmed: i.placement.versionId !== versionId,
                title: `Issue #${i.number}: ${i.title}`,
              },
            ]
          : [],
      ),
    );
  }, [placed, opened, versionId]);
  useEffect(() => viewerRef.current?.setPlacing(placing !== null), [placing, opened]);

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

  return (
    <Box h="calc(100vh - 90px)" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Group justify="space-between" wrap="wrap" gap="xs">
        <Group gap="sm">
          <Anchor component={Link} to={`/projects/${projectId}`} size="sm">
            ← Dosyalar
          </Anchor>
          <Title order={4}>PDF görüntüleyici</Title>
          {fileIssues.data && (
            <Button
              size="xs"
              variant={listOpen ? 'filled' : 'default'}
              onClick={() => setListOpen((o) => !o)}
            >
              Issues ({placed.length})
            </Button>
          )}
          {fileIssues.data?.canCreate && (
            <Button
              size="xs"
              color={placing ? 'orange' : 'blue'}
              onClick={() => setPlacing((p) => (p ? null : 'new'))}
            >
              {placing ? 'İptal – paftada noktaya tıklayın' : 'Issue ekle'}
            </Button>
          )}
        </Group>
        {state && (
          <Group gap="xs">
            <Button
              size="xs"
              variant="default"
              disabled={state.page <= 1}
              onClick={() => void v?.goToPage(state.page - 1)}
            >
              Önceki
            </Button>
            <NumberInput
              size="xs"
              w={64}
              min={1}
              max={state.pageCount}
              value={state.page}
              aria-label="Sayfa"
              onChange={(n) => typeof n === 'number' && void v?.goToPage(n)}
            />
            <Text size="sm" data-testid="pdf-page">
              Sayfa {state.page} / {state.pageCount}
            </Text>
            <Button
              size="xs"
              variant="default"
              disabled={state.page >= state.pageCount}
              onClick={() => void v?.goToPage(state.page + 1)}
            >
              Sonraki
            </Button>
            <ActionIcon variant="default" aria-label="Uzaklaştır" onClick={() => v?.zoom(1 / 1.25)}>
              −
            </ActionIcon>
            <Text size="sm" w={52} ta="center" data-testid="pdf-zoom">
              %{Math.round(state.scale * 100)}
            </Text>
            <ActionIcon variant="default" aria-label="Yakınlaştır" onClick={() => v?.zoom(1.25)}>
              +
            </ActionIcon>
            <Button size="xs" variant="default" onClick={() => v?.fit()}>
              Sığdır
            </Button>
            <Button size="xs" variant="default" onClick={() => v?.rotate()} aria-label="Döndür">
              Döndür ↻
            </Button>
            <form onSubmit={(e) => void search(e)}>
              <Group gap={4}>
                <TextInput
                  size="xs"
                  placeholder="Metin ara"
                  aria-label="Metin ara"
                  value={query}
                  onChange={(e) => setQuery(e.currentTarget.value)}
                />
                <Button size="xs" type="submit">
                  Ara
                </Button>
                {searched !== null && (
                  <Text size="xs" c="dimmed" data-testid="pdf-matches">
                    {state.matchCount === 0
                      ? 'Bulunamadı'
                      : `${state.matchIndex + 1} / ${state.matchCount}`}
                  </Text>
                )}
                {state.matchCount > 1 && (
                  <Button size="xs" variant="subtle" onClick={() => void v?.nextMatch()}>
                    Sonraki eşleşme
                  </Button>
                )}
              </Group>
            </form>
          </Group>
        )}
      </Group>
      <ErrorAlert error={viewUrl.error ?? loadError ?? issues.update.error} />
      <Box pos="relative" style={{ flex: 1, minHeight: 0, overflow: 'hidden', borderRadius: 4 }}>
        <div
          ref={containerRef}
          data-testid="pdf-canvas"
          style={{ position: 'absolute', inset: 0 }}
        />
        {!state && !loadError && (
          <Loader pos="absolute" top="50%" left="50%" aria-label="PDF yükleniyor" />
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
                    Bu dosyada Issue yok.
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
                        {ISSUE_STATUS_LABELS[i.status as IssueStatus]}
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
    </Box>
  );
}
