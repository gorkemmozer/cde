import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import { rotateNorm, unrotateNorm, type Pin } from './pins.js';
import { textRect } from './text-rect.js';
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
  /** Issue pinleri (dilim 2.4a); her çağrı listeyi değiştirir */
  setPins(pins: Pin[]): void;
  /** Yerleştirme kipi: tıklanan nokta `onPlace` ile bildirilir (sürükleme kaydırmaya devam eder) */
  setPlacing(on: boolean): void;
  /** Sayfaya gidip noktayı okunur ölçekte ortalar */
  focus(at: { page: number; x: number; y: number }): Promise<void>;
  dispose(): void;
}

export interface PdfViewerOptions {
  /** `pdfjs-dist/build/pdf.worker.mjs` URL'si (Vite: `?url`) */
  workerSrc: string;
  onChange?: (state: PdfViewerState) => void;
  onPinClick?: (id: string) => void;
  /** Yerleştirme kipinde tıklanan nokta (sayfa oranı, döndürmesiz) */
  onPlace?: (at: { page: number; x: number; y: number }) => void;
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
  // Pinler tuvalin üstünde DOM öğeleri: tıklanabilir, erişilebilir (aria-label)
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
  container.append(overlay);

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
  let pins: Pin[] = [];
  let placing = false;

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

  /** Sayfa oranı → ekran pikseli (kullanıcı döndürmesi ve görünüm uygulanmış) */
  const toScreen = (x: number, y: number) => {
    const vp = baseViewport();
    const [u, v] = rotateNorm(x, y, rotation);
    return {
      sx: u * vp.width * view.scale + view.offsetX,
      sy: v * vp.height * view.scale + view.offsetY,
    };
  };

  function drawPins() {
    overlay.replaceChildren();
    if (!page) return;
    for (const p of pins) {
      if (p.page !== pageNo) continue;
      const { sx, sy } = toScreen(p.x, p.y);
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = p.label;
      el.title = p.title ?? p.label;
      el.setAttribute('aria-label', p.title ?? p.label);
      el.dataset.pin = p.id;
      // İğne: alt ucu noktayı gösterir
      el.style.cssText =
        `position:absolute;left:${sx}px;top:${sy}px;transform:translate(-50%,-100%);` +
        `pointer-events:auto;min-width:24px;height:24px;padding:0 6px;border-radius:12px 12px 12px 0;` +
        `border:2px solid #fff;background:${p.color};color:#fff;font:600 11px sans-serif;cursor:pointer;` +
        `box-shadow:0 1px 3px rgba(0,0,0,.4);opacity:${p.dimmed ? 0.45 : 1}`;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        opts.onPinClick?.(p.id);
      });
      overlay.append(el);
    }
  }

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
    drawPins();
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
  let downAt: { x: number; y: number } | null = null;
  const onDown = (e: PointerEvent) => {
    drag = { x: e.clientX, y: e.clientY };
    downAt = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
  };
  const onMove = (e: PointerEvent) => {
    if (!drag) return;
    view = pan(view, e.clientX - drag.x, e.clientY - drag.y);
    drag = { x: e.clientX, y: e.clientY };
    schedule();
  };
  const cursor = () => (placing ? 'crosshair' : 'grab');
  const onUp = (e: PointerEvent) => {
    drag = null;
    canvas.style.cursor = cursor();
    // Yerleştirme: sürüklemeden bırakılan tık sayfa üzerindeyse noktayı bildirir
    const start = downAt;
    downAt = null;
    if (!placing || !page || !start) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) return;
    const r = canvas.getBoundingClientRect();
    const vp = baseViewport();
    const u = (e.clientX - r.left - view.offsetX) / view.scale / vp.width;
    const v = (e.clientY - r.top - view.offsetY) / view.scale / vp.height;
    if (u < 0 || u > 1 || v < 0 || v > 1) return;
    const [x, y] = unrotateNorm(u, v, rotation);
    opts.onPlace?.({ page: pageNo, x, y });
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
          matches.push({ page: n, rect: textRect(item.transform as number[], item.width, vp) });
        }
      }
      if (matches.length) await showMatch(0);
      else schedule();
      return matches.length;
    },
    async nextMatch() {
      if (matches.length) await showMatch((matchIndex + 1) % matches.length);
    },
    setPins(next) {
      pins = next;
      drawPins();
    },
    setPlacing(on) {
      placing = on;
      canvas.style.cursor = cursor();
    },
    async focus(at) {
      if (!doc) return;
      if (at.page !== pageNo) await goToPage(at.page);
      const vp = baseViewport();
      const [u, v] = rotateNorm(at.x, at.y, rotation);
      const { w, h } = size();
      const scale = Math.max(view.scale, 1.5);
      view = {
        scale,
        offsetX: w / 2 - u * vp.width * scale,
        offsetY: h / 2 - v * vp.height * scale,
      };
      schedule();
    },
    dispose() {
      cancelAnimationFrame(frame);
      task?.cancel();
      resize.disconnect();
      canvas.removeEventListener('wheel', onWheel);
      canvas.remove();
      overlay.remove();
      void loading?.destroy();
    },
  };
}
