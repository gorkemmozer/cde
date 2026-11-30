import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import { fitView, pan, zoomAt, type View } from './view.js';

export interface PdfViewerState {
  page: number;
  pageCount: number;
  /** 1 = PDF'in doğal boyutu (72 dpi) */
  scale: number;
  rotation: 0 | 90 | 180 | 270;
  matchCount: number;
  matchIndex: number;
}

export interface PdfViewer {
  open(data: ArrayBuffer): Promise<void>;
  state(): PdfViewerState;
  goToPage(page: number): Promise<void>;
  zoom(factor: number): void;
  fit(): void;
  rotate(): void;
  /** Tüm sayfalarda arar, ilk eşleşmeye gider; eşleşme sayısını döner */
  search(query: string): Promise<number>;
  nextMatch(): Promise<void>;
  dispose(): void;
}

export interface PdfViewerOptions {
  /** `pdfjs-dist/build/pdf.worker.mjs` URL'si (Vite: `?url`) */
  workerSrc: string;
  onChange?: (state: PdfViewerState) => void;
}

interface Match {
  page: number;
  /** Döndürülmüş, ölçek 1 sayfa koordinatında dikdörtgen */
  rect: [number, number, number, number];
}

const lower = (s: string) => s.toLocaleLowerCase('tr-TR');

export function createPdfViewer(container: HTMLElement, opts: PdfViewerOptions): PdfViewer {
  pdfjs.GlobalWorkerOptions.workerSrc = opts.workerSrc;
  const canvas = document.createElement('canvas');
  canvas.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:grab';
  container.append(canvas);

  let doc: PDFDocumentProxy | null = null;
  let loading: ReturnType<typeof pdfjs.getDocument> | null = null;
  let page: PDFPageProxy | null = null;
  let pageNo = 1;
  let rotation: PdfViewerState['rotation'] = 0;
  let view: View = { scale: 1, offsetX: 0, offsetY: 0 };
  let task: RenderTask | null = null;
  let frame = 0;
  let matches: Match[] = [];
  let matchIndex = -1;

  const size = () => ({ w: container.clientWidth, h: container.clientHeight });
  const baseViewport = () => {
    if (!page) throw new Error('PDF açık değil');
    return page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 });
  };
  const state = (): PdfViewerState => ({
    page: pageNo,
    pageCount: doc?.numPages ?? 0,
    scale: view.scale,
    rotation,
    matchCount: matches.length,
    matchIndex,
  });
  const changed = () => opts.onChange?.(state());

  async function draw() {
    if (!page) return;
    const dpr = window.devicePixelRatio || 1;
    const { w, h } = size();
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    task?.cancel();
    const viewport = page.getViewport({
      scale: view.scale * dpr,
      rotation: (page.rotate + rotation) % 360,
    });
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#868e96';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(view.offsetX * dpr, view.offsetY * dpr, viewport.width, viewport.height);
    // Yalnızca canvas (görünen bölge) kadar çizilir; sayfa ofsetle kaydırılır
    task = page.render({
      canvas,
      viewport,
      transform: [1, 0, 0, 1, view.offsetX * dpr, view.offsetY * dpr],
    });
    try {
      await task.promise;
    } catch (err) {
      if ((err as { name?: string }).name === 'RenderingCancelledException') return;
      throw err;
    }
    ctx.save();
    for (const [i, m] of matches.entries()) {
      if (m.page !== pageNo) continue;
      const [x0, y0, x1, y1] = m.rect;
      ctx.fillStyle = i === matchIndex ? 'rgba(250, 82, 82, 0.45)' : 'rgba(252, 196, 25, 0.45)';
      ctx.fillRect(
        (x0 * view.scale + view.offsetX) * dpr,
        (y0 * view.scale + view.offsetY) * dpr,
        (x1 - x0) * view.scale * dpr,
        (y1 - y0) * view.scale * dpr,
      );
    }
    ctx.restore();
  }

  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => void draw());
    changed();
  };

  function fit() {
    if (!page) return;
    const vp = baseViewport();
    const { w, h } = size();
    view = fitView(vp.width, vp.height, w, h);
    schedule();
  }

  async function goToPage(n: number) {
    if (!doc) return;
    pageNo = Math.min(doc.numPages, Math.max(1, n));
    page = await doc.getPage(pageNo);
    fit();
  }

  // Etkileşim: tekerlek = imleçte zoom, sürükleme = kaydırma
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    view = zoomAt(view, Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    schedule();
  };
  let drag: { x: number; y: number } | null = null;
  const onDown = (e: PointerEvent) => {
    drag = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
  };
  const onMove = (e: PointerEvent) => {
    if (!drag) return;
    view = pan(view, e.clientX - drag.x, e.clientY - drag.y);
    drag = { x: e.clientX, y: e.clientY };
    schedule();
  };
  const onUp = () => {
    drag = null;
    canvas.style.cursor = 'grab';
  };
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  const resize = new ResizeObserver(() => schedule());
  resize.observe(container);

  async function showMatch(i: number) {
    const m = matches[i];
    if (!m) return;
    matchIndex = i;
    if (m.page !== pageNo) await goToPage(m.page);
    // Eşleşmeyi ekranın ortasına getir (okunur bir ölçekle)
    const { w, h } = size();
    const scale = Math.max(view.scale, 2);
    const cx = (m.rect[0] + m.rect[2]) / 2;
    const cy = (m.rect[1] + m.rect[3]) / 2;
    view = { scale, offsetX: w / 2 - cx * scale, offsetY: h / 2 - cy * scale };
    schedule();
  }

  return {
    async open(data) {
      loading = pdfjs.getDocument({ data: new Uint8Array(data) });
      doc = await loading.promise;
      matches = [];
      matchIndex = -1;
      rotation = 0;
      await goToPage(1);
    },
    state,
    goToPage,
    zoom(factor) {
      const { w, h } = size();
      view = zoomAt(view, factor, w / 2, h / 2);
      schedule();
    },
    fit,
    rotate() {
      rotation = ((rotation + 90) % 360) as PdfViewerState['rotation'];
      matches = [];
      matchIndex = -1;
      fit();
    },
    async search(query) {
      matches = [];
      matchIndex = -1;
      const q = lower(query.trim());
      if (!doc || !q) {
        schedule();
        return 0;
      }
      for (let n = 1; n <= doc.numPages; n++) {
        const p = await doc.getPage(n);
        const vp = p.getViewport({ scale: 1, rotation: (p.rotate + rotation) % 360 });
        const content = await p.getTextContent();
        for (const item of content.items) {
          if (!('str' in item) || !lower(item.str).includes(q)) continue;
          const [, , , , ex, ey] = item.transform as number[];
          const hgt = Math.hypot(item.transform[2] ?? 0, item.transform[3] ?? 0) || item.height;
          // pdf.js 6'da convertToViewportRectangle yok: iki köşe ayrı dönüştürülür
          const [x0, y0] = vp.convertToViewportPoint(ex ?? 0, ey ?? 0) as [number, number];
          const [x1, y1] = vp.convertToViewportPoint((ex ?? 0) + item.width, (ey ?? 0) + hgt) as [
            number,
            number,
          ];
          matches.push({
            page: n,
            rect: [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)],
          });
        }
      }
      if (matches.length) await showMatch(0);
      else schedule();
      return matches.length;
    },
    async nextMatch() {
      if (matches.length) await showMatch((matchIndex + 1) % matches.length);
    },
    dispose() {
      cancelAnimationFrame(frame);
      task?.cancel();
      resize.disconnect();
      canvas.removeEventListener('wheel', onWheel);
      canvas.remove();
      void loading?.destroy();
    },
  };
}
