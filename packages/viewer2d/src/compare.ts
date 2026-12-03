// 2B sürüm karşılaştırma (dilim 2.9; Forma: Compare Files): iki PDF sayfası üst üste — A mavi,
// B kırmızı, ortak çizgiler koyu — ya da yan yana. Renklendirme tarayıcının birleştirme modlarıyla
// (GPU): sayfa gri tonlanır, "lighten" ile renge boyanır, iki katman "multiply" ile birleşir.
import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import { fitView, pan, zoomAt, type View } from './view.js';

export type CompareMode = 'overlay' | 'side';
export interface CompareLayers {
  a: boolean;
  b: boolean;
  /** Kapalıyken sayfalar özgün renkleriyle üst üste */
  colors: boolean;
}
export interface CompareState {
  mode: CompareMode;
  layers: CompareLayers;
  scale: number;
  /** B'nin A'ya göre kaydırması (PDF punto) */
  offset: { dx: number; dy: number };
  aligning: boolean;
}
export interface PdfCompare {
  /** Belgeleri ve sayfaları açar (sayfa 1'den başlar) */
  open(
    a: { data: ArrayBuffer; page: number },
    b: { data: ArrayBuffer; page: number },
  ): Promise<void>;
  setPages(a: number, b: number): Promise<void>;
  pageCounts(): { a: number; b: number };
  state(): CompareState;
  setMode(mode: CompareMode): void;
  setLayers(layers: Partial<CompareLayers>): void;
  /** Açıkken sürükleme B'yi kaydırır (hizalama), kapalıyken görünümü */
  setAligning(on: boolean): void;
  setOffset(offset: { dx: number; dy: number }): void;
  zoom(factor: number): void;
  fit(): void;
  dispose(): void;
}
export interface PdfCompareOptions {
  workerSrc: string;
  onChange?: (state: CompareState) => void;
}

/** Katman renkleri (Forma: biri mavi, diğeri kırmızı) */
export const COMPARE_COLORS = { a: 'rgb(0, 0, 255)', b: 'rgb(255, 0, 0)' } as const;
const BACKGROUND = '#868e96';

export function createPdfCompare(container: HTMLElement, opts: PdfCompareOptions): PdfCompare {
  pdfjs.GlobalWorkerOptions.workerSrc = opts.workerSrc;
  const canvas = document.createElement('canvas');
  canvas.dataset.testid = 'compare-canvas';
  canvas.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:grab';
  container.append(canvas);
  // Sayfa çizimlerinin önbelleği (canvas boyutunda); birleştirme bunlardan yapılır
  const raw = { a: document.createElement('canvas'), b: document.createElement('canvas') };

  const docs: { a: PDFDocumentProxy | null; b: PDFDocumentProxy | null } = { a: null, b: null };
  const pages: { a: PDFPageProxy | null; b: PDFPageProxy | null } = { a: null, b: null };
  const tasks: { a: RenderTask | null; b: RenderTask | null } = { a: null, b: null };
  const loading: {
    a: ReturnType<typeof pdfjs.getDocument> | null;
    b: ReturnType<typeof pdfjs.getDocument> | null;
  } = { a: null, b: null };
  let view: View = { scale: 1, offsetX: 0, offsetY: 0 };
  let mode: CompareMode = 'overlay';
  let layers: CompareLayers = { a: true, b: true, colors: true };
  let offset = { dx: 0, dy: 0 };
  let aligning = false;
  /** Hizalama sürüklemesi sırasında henüz yeniden çizilmemiş kaydırma (ekran pikseli) */
  let pendingShift = { x: 0, y: 0 };
  let frame = 0;
  let disposed = false;

  const dpr = () => window.devicePixelRatio || 1;
  const size = () => ({ w: container.clientWidth, h: container.clientHeight });
  /** Yan yana görünümde her belge kapsayıcının yarısında */
  const paneWidth = () => (mode === 'side' ? size().w / 2 : size().w);
  const viewport = (p: PDFPageProxy, scale = 1) => p.getViewport({ scale, rotation: p.rotate });
  const state = (): CompareState => ({
    mode,
    layers: { ...layers },
    scale: view.scale,
    offset: { ...offset },
    aligning,
  });
  const changed = () => opts.onChange?.(state());

  /**
   * Sayfayı yeni bir tuvale çizer: A görünüm konumunda, B kaydırmasıyla (ya da sağ yarıda). İptal
   * edilirse null (daha yeni bir çizim başladı). Gösterilen önbellek bitmeden değiştirilmez.
   */
  async function renderRaw(
    which: 'a' | 'b',
    width: number,
    height: number,
  ): Promise<HTMLCanvasElement | null> {
    const page = pages[which];
    const target = document.createElement('canvas');
    target.width = width;
    target.height = height;
    const ctx = target.getContext('2d');
    if (!page || !ctx) return null;
    tasks[which]?.cancel();
    const r = dpr();
    const vp = viewport(page, view.scale * r);
    let x = view.offsetX * r;
    let y = view.offsetY * r;
    if (which === 'b') {
      if (mode === 'side') x += paneWidth() * r;
      else {
        x += offset.dx * view.scale * r;
        y += offset.dy * view.scale * r;
      }
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, vp.width, vp.height);
    const task = page.render({ canvas: target, viewport: vp, transform: [1, 0, 0, 1, x, y] });
    tasks[which] = task;
    try {
      await task.promise;
    } catch (err) {
      if ((err as { name?: string }).name === 'RenderingCancelledException') return null;
      throw err;
    }
    if (tasks[which] === task) tasks[which] = null;
    return target;
  }

  /** Önbellekteki sayfayı gri tonlayıp renge boyar (yalnızca dolu pikseller) */
  function tinted(which: 'a' | 'b') {
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height;
    const ctx = out.getContext('2d');
    if (!ctx) return out;
    ctx.filter = 'grayscale(1)';
    ctx.drawImage(raw[which], 0, 0);
    ctx.filter = 'none';
    // "lighten": siyah → katman rengi, beyaz → beyaz; "destination-in" sayfa dışını saydam bırakır
    ctx.globalCompositeOperation = 'lighten';
    ctx.fillStyle = COMPARE_COLORS[which];
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(raw[which], 0, 0);
    return out;
  }

  /** Görünen tuvali önbellekten birleştirir (yeniden çizmeden; hizalamada hızlı) */
  function compose() {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (mode === 'side') {
      // Her belge kendi yarısına kırpılır (yakınlaşınca öbür yarıya taşmaz)
      const half = Math.round(paneWidth() * dpr());
      const clip = (x: number, w: number, img: HTMLCanvasElement) => {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, 0, w, canvas.height);
        ctx.clip();
        ctx.drawImage(img, 0, 0);
        ctx.restore();
      };
      if (layers.a) clip(0, half, raw.a);
      if (layers.b) clip(half, canvas.width - half, raw.b);
      // Ayırıcı çizgi
      ctx.fillStyle = '#495057';
      ctx.fillRect(Math.round(paneWidth() * dpr()) - 1, 0, 2, canvas.height);
      return;
    }
    const a = layers.colors ? tinted('a') : raw.a;
    const b = layers.colors ? tinted('b') : raw.b;
    if (layers.a) ctx.drawImage(a, 0, 0);
    if (layers.b) {
      ctx.globalCompositeOperation = layers.a ? 'multiply' : 'source-over';
      ctx.drawImage(b, pendingShift.x * dpr(), pendingShift.y * dpr());
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  /** Çizimler sıralıdır: yalnızca en son başlayan çizim bitince önbellek değişir ve gösterilir */
  let drawSeq = 0;
  async function draw() {
    if (!pages.a || !pages.b) return;
    const seq = ++drawSeq;
    const r = dpr();
    const { w, h } = size();
    const width = Math.max(1, Math.round(w * r));
    const height = Math.max(1, Math.round(h * r));
    const [a, b] = await Promise.all([
      renderRaw('a', width, height),
      renderRaw('b', width, height),
    ]);
    // İptal edilen ya da eskiyen çizim yarım önbellek göstermez (yavaş ortamda hizalama
    // kayboluyordu, roadmap §5.33)
    if (disposed || seq !== drawSeq || !a || !b) return;
    raw.a = a;
    raw.b = b;
    canvas.width = width;
    canvas.height = height;
    // Sürükleme sürerken gelen çizim bekleyen kaydırmayı sıfırlamaz (bırakınca kalıcıya çevrilir)
    compose();
  }

  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => void draw());
    changed();
  };

  function fit() {
    if (!pages.a || !pages.b) return;
    const a = viewport(pages.a);
    const b = viewport(pages.b);
    const { h } = size();
    // İki sayfanın da sığacağı ölçek (üst üste: büyük olanın kutusu)
    view = fitView(Math.max(a.width, b.width), Math.max(a.height, b.height), paneWidth(), h);
    schedule();
  }

  // Etkileşim: tekerlek = imleçte zoom; sürükleme = kaydırma ya da (hizalamada) B'yi taşıma
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    // Yan yana: sağ yarıdaki imleç sol yarıdaki karşılığına çevrilir (görünüm ortak)
    let x = e.clientX - rect.left;
    if (mode === 'side' && x > paneWidth()) x -= paneWidth();
    view = zoomAt(view, Math.exp(-e.deltaY * 0.0015), x, e.clientY - rect.top);
    schedule();
  };
  let drag: { x: number; y: number; startX: number; startY: number } | null = null;
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = aligning ? 'move' : 'grabbing';
  };
  const onMove = (e: PointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (aligning && mode === 'overlay') {
      // Önbellekteki B kaydırılarak gösterilir; bırakınca yeniden çizilir
      pendingShift = { x: pendingShift.x + dx, y: pendingShift.y + dy };
      compose();
      return;
    }
    view = pan(view, dx, dy);
    schedule();
  };
  const onUp = () => {
    if (!drag) return;
    drag = null;
    canvas.style.cursor = aligning ? 'move' : 'grab';
    if (aligning && mode === 'overlay' && (pendingShift.x || pendingShift.y)) {
      offset = {
        dx: offset.dx + pendingShift.x / view.scale,
        dy: offset.dy + pendingShift.y / view.scale,
      };
      pendingShift = { x: 0, y: 0 };
      schedule();
    }
  };
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  const resize = new ResizeObserver(() => schedule());
  resize.observe(container);

  return {
    async open(a, b) {
      loading.a = pdfjs.getDocument({ data: new Uint8Array(a.data) });
      loading.b = pdfjs.getDocument({ data: new Uint8Array(b.data) });
      const [da, db] = await Promise.all([loading.a.promise, loading.b.promise]);
      docs.a = da;
      docs.b = db;
      await this.setPages(a.page, b.page);
    },
    async setPages(a, b) {
      if (!docs.a || !docs.b) return;
      [pages.a, pages.b] = await Promise.all([
        docs.a.getPage(Math.min(docs.a.numPages, Math.max(1, a))),
        docs.b.getPage(Math.min(docs.b.numPages, Math.max(1, b))),
      ]);
      fit();
    },
    pageCounts: () => ({ a: docs.a?.numPages ?? 0, b: docs.b?.numPages ?? 0 }),
    state,
    setMode(m) {
      mode = m;
      pendingShift = { x: 0, y: 0 };
      if (m === 'side') aligning = false;
      canvas.style.cursor = aligning ? 'move' : 'grab';
      fit();
    },
    setLayers(l) {
      layers = { ...layers, ...l };
      compose();
      changed();
    },
    setAligning(on) {
      aligning = on && mode === 'overlay';
      canvas.style.cursor = aligning ? 'move' : 'grab';
      changed();
    },
    setOffset(o) {
      offset = { ...o };
      pendingShift = { x: 0, y: 0 };
      schedule();
    },
    zoom(factor) {
      const { h } = size();
      view = zoomAt(view, factor, paneWidth() / 2, h / 2);
      schedule();
    },
    fit,
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      tasks.a?.cancel();
      tasks.b?.cancel();
      void loading.a?.destroy();
      void loading.b?.destroy();
      canvas.remove();
    },
  };
}
