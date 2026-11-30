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
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useViewUrl } from '../../api/hooks.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';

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

  useEffect(() => {
    const url = viewUrl.data?.url;
    const container = containerRef.current;
    if (!url || !container) return;
    const viewer = createPdfViewer(container, { workerSrc: pdfWorkerUrl, onChange: setState });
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
      <ErrorAlert error={viewUrl.error ?? loadError} />
      <Box pos="relative" style={{ flex: 1, minHeight: 0, overflow: 'hidden', borderRadius: 4 }}>
        <div
          ref={containerRef}
          data-testid="pdf-canvas"
          style={{ position: 'absolute', inset: 0 }}
        />
        {!state && !loadError && (
          <Loader pos="absolute" top="50%" left="50%" aria-label="PDF yükleniyor" />
        )}
      </Box>
    </Box>
  );
}
