import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import {
  arrowHead,
  BOX_KINDS,
  bounds,
  boxOf,
  cloudPath,
  dragHandle,
  handles,
  MAX_PEN_POINTS,
  styleForScale,
  thinPath,
  translate,
  type Markup2d,
  type MarkupShape2d,
  type MarkupStyle2d,
  type MarkupTool,
  type Pt,
} from './markups.js';
import { rotateNorm, unrotateNorm, type Pin } from './pins.js';
import { textRect } from './text-rect.js';
import { fitView, pan, zoomAt, type View } from './view.js';

/**
 * Issue işareti (APC Tasarım Sistemi 2, IssueMarker): sivri köşeli etiket, mono numara, beyaz kenar.
 * Renk duruma göre çağırandan gelir; yazı tipi sayfanın `--font-mono` token'ı.
 */
const MARKER_STYLE =
  'box-sizing:border-box;min-width:26px;height:24px;padding:0 6px;border-radius:7px 7px 7px 2px;' +
  'border:2px solid #fff;color:#fff;font:600 12px/1 var(--font-mono, ui-monospace, monospace);' +
  'text-shadow:0 0 2px rgba(0,0,0,.55);filter:drop-shadow(0 1px 2px rgba(0,0,0,.3));cursor:pointer;';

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
  /** 2B işaretlemeler (dilim 2.5a); her çağrı listeyi değiştirir */
  setMarkups(markups: Markup2d[]): void;
  /** Geçerli sayfanın boyutu (PDF noktası, `/Rotate` uygulanmış, kullanıcı döndürmesi yok) */
  pageSize(): { width: number; height: number } | null;
  /** null: işaretleme etkileşimi yok; 'select': seç/taşı; tür adı: o türü çiz */
  setMarkupTool(tool: MarkupTool): void;
  /** Yeni çizilecek işaretlemelerin stili */
  setMarkupStyle(style: MarkupStyle2d): void;
  selectMarkup(id: string | null): void;
  dispose(): void;
}

export interface PdfViewerOptions {
  /** `pdfjs-dist/build/pdf.worker.mjs` URL'si (Vite: `?url`) */
  workerSrc: string;
  onChange?: (state: PdfViewerState) => void;
  onPinClick?: (id: string) => void;
  /** Yerleştirme kipinde tıklanan nokta (sayfa oranı, döndürmesiz) */
  onPlace?: (at: { page: number; x: number; y: number }) => void;
  /** Çizimi biten yeni işaretleme (noktalar sayfa oranı, döndürmesiz) */
  onMarkupCreate?: (m: { page: number; shape: MarkupShape2d; style: MarkupStyle2d }) => void;
  /** Taşınan/boyutlandırılan/metni değişen işaretleme */
  onMarkupChange?: (id: string, shape: MarkupShape2d) => void;
  onMarkupSelect?: (id: string | null) => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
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
  // İşaretlemeler tuvalin üstünde SVG katmanı (pinlerin altında)
  const svg = svgEl('svg', { 'data-testid': 'markup-layer' });
  svg.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:hidden';
  container.append(svg);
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
  let markups: Markup2d[] = [];
  let markupTool: MarkupTool = null;
  let markupStyle: MarkupStyle2d = { stroke: '#e03131', width: 2, fill: null, fontSize: 14 };
  let selected: string | null = null;
  /** Çizilmekte olan yeni işaretleme */
  let draft: { shape: MarkupShape2d; style: MarkupStyle2d; start: Pt } | null = null;
  /** Taşınan/boyutlandırılan işaretleme: başlangıç (ekran) ve güncel noktalar (sayfa oranı) */
  let moving: {
    id: string;
    kind: MarkupShape2d['kind'];
    handle: number | null;
    from: Pt;
    screen: Pt[];
    points: Pt[];
  } | null = null;
  let editor: HTMLTextAreaElement | null = null;

  const size = () => ({ w: container.clientWidth, h: container.clientHeight });
  const baseViewport = () => {
    if (!page) throw new Error('No PDF is open');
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

  /** Ekran pikseli (kapsayıcıya göre) → sayfa oranı (döndürmesiz) */
  const fromScreen = ([sx, sy]: Pt): Pt => {
    const vp = baseViewport();
    const u = (sx - view.offsetX) / view.scale / vp.width;
    const v = (sy - view.offsetY) / view.scale / vp.height;
    return unrotateNorm(u, v, rotation);
  };
  const toPt = ([x, y]: Pt): Pt => {
    const { sx, sy } = toScreen(x, y);
    return [sx, sy];
  };
  const local = (e: { clientX: number; clientY: number }): Pt => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const drawing = () => markupTool !== null && markupTool !== 'select';

  /** Bir işaretlemenin görünen geometrisi (ekran pikseli) */
  function geometry(shape: MarkupShape2d, style: MarkupStyle2d, pts: Pt[]): SVGElement[] {
    const sw = Math.max(1, style.width * view.scale);
    const [a, b] = pts as [Pt, Pt];
    switch (shape.kind) {
      case 'pen':
        return [svgEl('polyline', { points: pts.map((p) => p.join(',')).join(' '), fill: 'none' })];
      case 'line':
        return [svgEl('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1] })];
      case 'arrow': {
        const [w1, w2] = arrowHead(a, b, Math.max(8, sw * 4));
        return [
          svgEl('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1] }),
          svgEl('polygon', {
            points: [b, w1, w2].map((p) => p.join(',')).join(' '),
            fill: style.stroke,
            'fill-opacity': 1,
          }),
        ];
      }
      case 'rect':
      case 'text': {
        const box = boxOf(a, b);
        return [svgEl('rect', { x: box.x, y: box.y, width: box.w, height: box.h })];
      }
      case 'stamp': {
        const box = boxOf(a, b);
        const rounded = shape.stampView?.style.corner === 'rounded';
        const r = rounded ? Math.min(box.w, box.h) * 0.12 : 0;
        return [svgEl('rect', { x: box.x, y: box.y, width: box.w, height: box.h, rx: r, ry: r })];
      }
      case 'ellipse': {
        const box = boxOf(a, b);
        return [
          svgEl('ellipse', {
            cx: box.x + box.w / 2,
            cy: box.y + box.h / 2,
            rx: box.w / 2,
            ry: box.h / 2,
          }),
        ];
      }
      case 'cloud':
        // Yay boyu çizgi kalınlığıyla orantılı: sayfayla birlikte ölçeklenir
        return [svgEl('path', { d: cloudPath(boxOf(a, b), Math.max(5, sw * 4)) })];
    }
  }

  function renderMarkup(m: Markup2d, points: Pt[], interactive: boolean): SVGGElement {
    const { shape, style } = m;
    const pts = points.map(toPt);
    const sw = Math.max(1, style.width * view.scale);
    const g = svgEl('g', {
      stroke: style.stroke,
      'stroke-width': sw,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      fill: style.fill ?? (shape.kind === 'text' ? '#ffffff' : 'none'),
      'fill-opacity': shape.kind === 'text' ? 0.85 : 0.3,
    });
    if (m.id) {
      g.dataset.markup = m.id;
      g.setAttribute('role', 'img');
      g.setAttribute('aria-label', m.title ?? 'Markup');
    }
    for (const el of geometry(shape, style, pts)) {
      el.setAttribute('pointer-events', 'none');
      g.append(el);
    }
    if (shape.kind === 'stamp' && shape.stampView) {
      const v = shape.stampView;
      g.setAttribute('stroke', v.style.color);
      g.setAttribute('stroke-width', String(v.style.borderWidth * view.scale));
      if (v.style.borderWidth === 0) g.setAttribute('stroke', 'none');
      g.setAttribute('fill', '#ffffff');
      g.setAttribute('fill-opacity', '0.9');
      g.setAttribute('opacity', String(v.style.opacity));
      const box = boxOf(pts[0] as Pt, pts[1] as Pt);
      const fo = svgEl('foreignObject', { x: box.x, y: box.y, width: box.w, height: box.h });
      fo.setAttribute('pointer-events', 'none');
      const div = document.createElement('div');
      div.dataset.stamp = 'true';
      const fs = style.fontSize * view.scale;
      div.style.cssText =
        `width:100%;height:100%;box-sizing:border-box;padding:${6 * view.scale}px ${8 * view.scale}px;` +
        `overflow:hidden;text-align:${v.style.align};color:${v.style.color};font-family:sans-serif;` +
        `word-break:break-word`;
      for (const l of v.lines) {
        const line = document.createElement('div');
        line.textContent = l.text;
        line.style.cssText = `font-size:${fs * l.scale}px;line-height:1.25;font-weight:${l.bold ? 700 : 400}`;
        div.append(line);
      }
      fo.append(div);
      g.append(fo);
    }
    if (shape.kind === 'text') {
      const box = boxOf(pts[0] as Pt, pts[1] as Pt);
      const fo = svgEl('foreignObject', { x: box.x, y: box.y, width: box.w, height: box.h });
      fo.setAttribute('pointer-events', 'none');
      const div = document.createElement('div');
      div.textContent = shape.text ?? '';
      div.style.cssText =
        `width:100%;height:100%;box-sizing:border-box;padding:2px 4px;overflow:hidden;` +
        `white-space:pre-wrap;word-break:break-word;color:${style.stroke};` +
        `font:${style.fontSize * view.scale}px/1.2 sans-serif`;
      fo.append(div);
      g.append(fo);
    }
    if (interactive) {
      // Görünmez, kalın isabet alanı: ince çizgiler de kolayca seçilir
      const filled = style.fill !== null || shape.kind === 'text';
      for (const el of geometry(shape, style, pts).slice(0, 1)) {
        el.setAttribute('stroke', 'transparent');
        el.setAttribute('fill', filled ? 'transparent' : 'none');
        el.setAttribute('stroke-width', String(sw + 10));
        el.setAttribute('pointer-events', filled ? 'all' : 'stroke');
        el.style.cursor = m.editable ? 'move' : 'pointer';
        el.addEventListener('pointerdown', (e) => startMove(e, m, null));
        if (shape.kind === 'text' && m.editable)
          el.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            editText(m);
          });
        g.append(el);
      }
    }
    return g;
  }

  function renderSelection(m: Markup2d, points: Pt[]) {
    const pts = points.map(toPt);
    const b =
      m.shape.kind === 'pen' || !BOX_KINDS.includes(m.shape.kind)
        ? bounds(pts)
        : boxOf(pts[0] as Pt, pts[1] as Pt);
    const g = svgEl('g', { 'data-testid': 'markup-selection' });
    g.append(
      svgEl('rect', {
        x: b.x - 4,
        y: b.y - 4,
        width: b.w + 8,
        height: b.h + 8,
        fill: 'none',
        stroke: '#1971c2',
        'stroke-dasharray': '4 3',
        'pointer-events': 'none',
      }),
    );
    if (!m.editable) return g;
    handles({ kind: m.shape.kind, points: pts }).forEach((h, i) => {
      const el = svgEl('rect', {
        x: h[0] - 5,
        y: h[1] - 5,
        width: 10,
        height: 10,
        fill: '#fff',
        stroke: '#1971c2',
        'stroke-width': 1.5,
        'pointer-events': 'all',
        'data-handle': i,
      });
      el.style.cursor = 'crosshair';
      el.addEventListener('pointerdown', (e) => startMove(e, m, i));
      g.append(el);
    });
    return g;
  }

  function drawMarkups() {
    svg.replaceChildren();
    if (!page) return;
    const interactive = markupTool === 'select';
    for (const m of markups) {
      if (m.page !== pageNo) continue;
      const pts = moving?.id === m.id ? moving.points : m.shape.points;
      svg.append(renderMarkup(m, pts, interactive));
    }
    if (draft)
      svg.append(
        renderMarkup(
          { id: '', page: pageNo, shape: draft.shape, style: draft.style, editable: false },
          draft.shape.points,
          false,
        ),
      );
    const sel = markups.find((m) => m.id === selected && m.page === pageNo);
    if (sel && interactive)
      svg.append(renderSelection(sel, moving?.id === sel.id ? moving.points : sel.shape.points));
  }

  function select(id: string | null) {
    if (selected === id) return;
    selected = id;
    opts.onMarkupSelect?.(id);
    drawMarkups();
  }

  // Seçili işaretlemeyi taşıma (handle null) ya da tutamaçla boyutlandırma; pencere dinleyicileri
  // kullanılır çünkü SVG her karede yeniden kurulur
  function startMove(e: PointerEvent, m: Markup2d, handle: number | null) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    select(m.id);
    if (!m.editable) return;
    const screen = m.shape.points.map(toPt);
    moving = {
      id: m.id,
      kind: m.shape.kind,
      handle,
      from: local(e),
      screen,
      points: m.shape.points,
    };
    let moved = false;
    const onMoveWin = (ev: PointerEvent) => {
      if (!moving) return;
      const [x, y] = local(ev);
      const dx = x - moving.from[0];
      const dy = y - moving.from[1];
      if (Math.hypot(dx, dy) > 2) moved = true;
      const next =
        moving.handle === null
          ? translate(moving.screen, dx, dy)
          : dragHandle({ kind: moving.kind, points: moving.screen }, moving.handle, [
              (handles({ kind: moving.kind, points: moving.screen })[moving.handle] as Pt)[0] + dx,
              (handles({ kind: moving.kind, points: moving.screen })[moving.handle] as Pt)[1] + dy,
            ]);
      moving.points = next.map(fromScreen);
      drawMarkups();
    };
    const onUpWin = () => {
      window.removeEventListener('pointermove', onMoveWin);
      window.removeEventListener('pointerup', onUpWin);
      const done = moving;
      moving = null;
      if (done && moved) {
        const target = markups.find((x) => x.id === done.id);
        if (target) {
          const shape = { ...target.shape, points: done.points };
          // İyimser: sunucu yanıtı gelene kadar yeni konumda görünür
          markups = markups.map((x) => (x.id === done.id ? { ...x, shape } : x));
          opts.onMarkupChange?.(done.id, shape);
        }
      }
      drawMarkups();
    };
    window.addEventListener('pointermove', onMoveWin);
    window.addEventListener('pointerup', onUpWin);
  }

  /** Metin kutusu düzenleyicisi (yeni metin ya da var olanı değiştirme) */
  function openEditor(
    points: Pt[],
    style: MarkupStyle2d,
    initial: string,
    commit: (t: string) => void,
    cancel: () => void,
  ) {
    closeEditor();
    const pts = points.map(toPt);
    const box = boxOf(pts[0] as Pt, pts[1] as Pt);
    const ta = document.createElement('textarea');
    ta.value = initial;
    ta.setAttribute('aria-label', 'Markup text');
    ta.style.cssText =
      `position:absolute;left:${box.x}px;top:${box.y}px;width:${Math.max(box.w, 80)}px;` +
      `height:${Math.max(box.h, 28)}px;box-sizing:border-box;padding:2px 4px;resize:none;` +
      `font:${style.fontSize * view.scale}px/1.2 sans-serif;color:${style.stroke};` +
      `border:1px dashed ${style.stroke};background:rgba(255,255,255,.95);outline:none;z-index:2`;
    container.append(ta);
    editor = ta;
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      const text = ta.value.trim();
      ta.remove();
      if (editor === ta) editor = null;
      if (ok && text) commit(text);
      else cancel();
      drawMarkups();
    };
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        finish(true);
      }
    });
    ta.addEventListener('blur', () => finish(true));
    ta.addEventListener('pointerdown', (e) => e.stopPropagation());
    requestAnimationFrame(() => ta.focus());
  }
  function closeEditor() {
    editor?.blur();
  }

  function editText(m: Markup2d) {
    openEditor(
      m.shape.points,
      m.style,
      m.shape.text ?? '',
      (text) => {
        if (text === m.shape.text) return;
        const shape = { ...m.shape, text };
        markups = markups.map((x) => (x.id === m.id ? { ...x, shape } : x));
        opts.onMarkupChange?.(m.id, shape);
      },
      () => undefined,
    );
  }

  /** Çizimi bitir: çok küçük çizimler yok sayılır; metin kutusu düzenleyiciyle tamamlanır */
  function finishDraft(end: Pt) {
    const d = draft;
    if (!d) return;
    const kind = d.shape.kind;
    const size = Math.hypot(end[0] - d.start[0], end[1] - d.start[1]);
    if (kind === 'pen') {
      draft = null;
      if (d.shape.points.length >= 2 && size + d.shape.points.length > 3)
        opts.onMarkupCreate?.({
          page: pageNo,
          shape: { kind, points: thinPath(d.shape.points, 0, MAX_PEN_POINTS) },
          style: d.style,
        });
    } else if (kind === 'text') {
      if (size < 4)
        d.shape.points = [fromScreen(d.start), fromScreen([d.start[0] + 180, d.start[1] + 44])];
      const page0 = pageNo;
      openEditor(
        d.shape.points,
        d.style,
        '',
        (text) => {
          draft = null;
          opts.onMarkupCreate?.({ page: page0, shape: { ...d.shape, text }, style: d.style });
        },
        () => {
          draft = null;
        },
      );
    } else {
      draft = null;
      if (size >= 4) opts.onMarkupCreate?.({ page: pageNo, shape: d.shape, style: d.style });
    }
    drawMarkups();
  }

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
      // İşaret (APC IssueMarker): sivri köşeli etiket, mono numara; alt-orta nokta yeri gösterir
      el.style.cssText =
        `position:absolute;left:${sx}px;top:${sy}px;transform:translate(-50%,-100%);` +
        `pointer-events:auto;${MARKER_STYLE}background:${p.color};opacity:${p.dimmed ? 0.45 : 1}`;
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
    drawMarkups();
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
    if (drawing() && page && e.button === 0) {
      if (editor) return; // açık metin düzenleyicisi önce kapanır (blur)
      const at = local(e);
      const p = fromScreen(at);
      const kind = markupTool as MarkupShape2d['kind'];
      draft = {
        shape: { kind, points: kind === 'pen' ? [p] : [p, p] },
        style: styleForScale(markupStyle, view.scale),
        start: at,
      };
      canvas.setPointerCapture(e.pointerId);
      drawMarkups();
      return;
    }
    drag = { x: e.clientX, y: e.clientY };
    downAt = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
  };
  const onMove = (e: PointerEvent) => {
    if (draft && !editor) {
      const at = local(e);
      const p = fromScreen(at);
      if (draft.shape.kind === 'pen') {
        const last = toPt(draft.shape.points[draft.shape.points.length - 1] as Pt);
        if (Math.hypot(at[0] - last[0], at[1] - last[1]) >= 1.5) draft.shape.points.push(p);
      } else draft.shape.points = [draft.shape.points[0] as Pt, p];
      drawMarkups();
      return;
    }
    if (!drag) return;
    view = pan(view, e.clientX - drag.x, e.clientY - drag.y);
    drag = { x: e.clientX, y: e.clientY };
    schedule();
  };
  const cursor = () => (placing || drawing() ? 'crosshair' : 'grab');
  const onUp = (e: PointerEvent) => {
    if (draft && !editor) {
      finishDraft(local(e));
      return;
    }
    // Seç kipinde boş yere (sürüklemeden) tıklama seçimi kaldırır
    if (
      markupTool === 'select' &&
      downAt &&
      Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) <= 4
    )
      select(null);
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
    pageSize() {
      if (!page) return null;
      const vp = page.getViewport({ scale: 1, rotation: page.rotate });
      return { width: vp.width, height: vp.height };
    },
    setMarkups(next) {
      markups = next;
      if (selected && !next.some((m) => m.id === selected)) select(null);
      drawMarkups();
    },
    setMarkupTool(next) {
      markupTool = next;
      draft = null;
      closeEditor();
      if (next !== 'select') select(null);
      canvas.style.cursor = cursor();
      drawMarkups();
    },
    setMarkupStyle(next) {
      markupStyle = next;
    },
    selectMarkup(id) {
      select(id);
    },
    dispose() {
      cancelAnimationFrame(frame);
      editor?.remove();
      svg.remove();
      task?.cancel();
      resize.disconnect();
      canvas.removeEventListener('wheel', onWheel);
      canvas.remove();
      overlay.remove();
      void loading?.destroy();
    },
  };
}
