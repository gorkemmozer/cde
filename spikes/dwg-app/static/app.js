// DWG deneme uygulaması – arayüz. pdf.js ürünle aynı sürüm (6.5.438); yerel kopya varsa o, yoksa CDN.
const PDFJS_VERSION = '6.5.438';
const CDN = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build`;
let base = '/static/vendor';
const pdfjs = await import(`${base}/pdf.min.mjs`).catch(() => {
  base = CDN;
  return import(`${CDN}/pdf.min.mjs`);
});
pdfjs.GlobalWorkerOptions.workerSrc = `${base}/pdf.worker.min.mjs`;

const $ = (s) => document.querySelector(s);
const PT_MM = 25.4 / 72;

async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error || res.statusText);
  return data;
}
const fmt = (n, d = 1) => (n == null ? '—' : Number(n).toLocaleString('tr-TR', { maximumFractionDigits: d }));

// --- Görüntüleyici: yakınlaştırma (tekerlek), kaydırma (sürükle), iki noktalı ölçü ---

class Viewer {
  constructor(el) {
    this.el = el;
    this.canvas = document.createElement('canvas');
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.busy = Object.assign(document.createElement('div'), { className: 'busy', hidden: true });
    el.append(this.canvas, this.svg, this.busy);
    this.scale = 1;
    this.pan = { x: 0, y: 0 };
    this.drawn = null; // son çizimin ölçeği ve konumu (önizleme için)
    this.source = null;
    this.measuring = false;
    this.pending = null; // ölçünün ilk noktası
    this.lines = []; // { a, b } sayfa birimiyle
    this.onMeasure = () => {};
    this.bind();
    new ResizeObserver(() => this.redraw()).observe(el);
  }

  bind() {
    let drag = null;
    this.el.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY, pan: { ...this.pan }, moved: false };
      this.el.setPointerCapture(e.pointerId);
    });
    this.el.addEventListener('pointermove', (e) => {
      if (drag) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
        if (drag.moved) {
          this.pan = { x: drag.pan.x + dx, y: drag.pan.y + dy };
          this.preview();
        }
      } else if (this.pending) this.drawOverlay(this.toPage(e));
    });
    this.el.addEventListener('pointerup', (e) => {
      const wasDrag = drag?.moved;
      drag = null;
      if (wasDrag) return this.redraw();
      if (!this.measuring || !this.source) return;
      const p = this.toPage(e);
      if (!this.pending) this.pending = p;
      else {
        const line = { a: this.pending, b: p };
        this.pending = null;
        this.lines.push(line);
        this.onMeasure(line);
      }
      this.drawOverlay();
    });
    this.el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const r = this.el.getBoundingClientRect();
        const c = { x: e.clientX - r.left, y: e.clientY - r.top };
        const k = Math.exp(-e.deltaY * 0.0015);
        const next = Math.min(Math.max(this.scale * k, 0.02), 400);
        this.pan = {
          x: c.x - ((c.x - this.pan.x) * next) / this.scale,
          y: c.y - ((c.y - this.pan.y) * next) / this.scale,
        };
        this.scale = next;
        this.preview();
        clearTimeout(this.wheelTimer);
        this.wheelTimer = setTimeout(() => this.redraw(), 180);
      },
      { passive: false },
    );
  }

  toPage(e) {
    const r = this.el.getBoundingClientRect();
    return { x: (e.clientX - r.left - this.pan.x) / this.scale, y: (e.clientY - r.top - this.pan.y) / this.scale };
  }

  async setPdf(url) {
    const doc = await pdfjs.getDocument({ url, isEvalSupported: false }).promise;
    const page = await doc.getPage(1);
    const vp = page.getViewport({ scale: 1 });
    this.setSource({
      kind: 'pdf',
      width: vp.width,
      height: vp.height,
      draw: async (ctx, scale, pan, dpr) => {
        this.task?.cancel();
        this.task = page.render({
          canvas: ctx.canvas,
          canvasContext: ctx,
          viewport: page.getViewport({ scale: scale * dpr }),
          transform: [1, 0, 0, 1, pan.x * dpr, pan.y * dpr],
          background: 'white',
        });
        await this.task.promise;
      },
    });
  }

  async setImage(url) {
    const img = new Image();
    img.src = url;
    await img.decode();
    this.setSource({
      kind: 'image',
      width: img.naturalWidth,
      height: img.naturalHeight,
      draw: async (ctx, scale, pan, dpr) => {
        ctx.setTransform(scale * dpr, 0, 0, scale * dpr, pan.x * dpr, pan.y * dpr);
        ctx.imageSmoothingEnabled = scale < 1;
        ctx.drawImage(img, 0, 0);
      },
    });
  }

  clear() {
    this.source = null;
    this.lines = [];
    this.pending = null;
    const ctx = this.canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.drawOverlay();
  }

  setSource(src) {
    this.source = src;
    this.lines = [];
    this.pending = null;
    this.fit();
  }

  fit() {
    if (!this.source) return;
    const { clientWidth: w, clientHeight: h } = this.el;
    this.scale = Math.min(w / this.source.width, h / this.source.height) * 0.96;
    this.pan = { x: (w - this.source.width * this.scale) / 2, y: (h - this.source.height * this.scale) / 2 };
    this.redraw();
  }

  /** Yeniden çizim beklenirken son çizimi CSS ile kaydır/ölçekle */
  preview() {
    if (this.drawn) {
      const k = this.scale / this.drawn.scale;
      const tx = this.pan.x - this.drawn.pan.x * k;
      const ty = this.pan.y - this.drawn.pan.y * k;
      this.canvas.style.transform = `translate(${tx}px, ${ty}px) scale(${k})`;
    }
    this.drawOverlay();
  }

  async redraw() {
    if (!this.source) return;
    const dpr = window.devicePixelRatio || 1;
    const { clientWidth: w, clientHeight: h } = this.el;
    const state = { scale: this.scale, pan: { ...this.pan } };
    // Arka tuvale çiz, bitince değiştir (çizim sırasında görüntü bozulmasın)
    const off = document.createElement('canvas');
    off.width = Math.round(w * dpr);
    off.height = Math.round(h * dpr);
    const ctx = off.getContext('2d');
    ctx.fillStyle = '#8a8f98';
    ctx.fillRect(0, 0, off.width, off.height);
    this.busy.hidden = false;
    this.busy.textContent = 'Çiziliyor…';
    const t = performance.now();
    try {
      await this.source.draw(ctx, state.scale, state.pan, dpr);
    } catch (e) {
      if (e?.name === 'RenderingCancelledException') return;
      throw e;
    }
    this.lastDrawMs = performance.now() - t;
    this.busy.hidden = true;
    this.canvas.width = off.width;
    this.canvas.height = off.height;
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.canvas.getContext('2d').drawImage(off, 0, 0);
    this.drawn = state;
    this.preview();
  }

  drawOverlay(cursor) {
    const s = (p) => ({ x: p.x * this.scale + this.pan.x, y: p.y * this.scale + this.pan.y });
    const parts = this.lines.map((l, i) => {
      const a = s(l.a);
      const b = s(l.b);
      return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#e6007e" stroke-width="2"/>
        <circle cx="${a.x}" cy="${a.y}" r="3" fill="#e6007e"/><circle cx="${b.x}" cy="${b.y}" r="3" fill="#e6007e"/>
        <text x="${(a.x + b.x) / 2 + 6}" y="${(a.y + b.y) / 2 - 6}" fill="#e6007e" font-size="13" font-weight="bold">${i + 1}</text>`;
    });
    if (this.pending) {
      const a = s(this.pending);
      parts.push(`<circle cx="${a.x}" cy="${a.y}" r="3" fill="#e6007e"/>`);
      if (cursor) {
        const b = s(cursor);
        parts.push(`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#e6007e" stroke-dasharray="4 3"/>`);
      }
    }
    this.svg.innerHTML = parts.join('');
  }
}

// --- Durum ---

const viewer = new Viewer($('#viewer'));
let files = [];
let current = null; // seçili dosya sonucu
let layoutName = null;
let tab = 'ours';
let measurements = []; // { label, view, paperMm, expected }

const entry = () => current?.renders?.[layoutName] ?? {};

async function loadEnv() {
  const env = await api('/api/env');
  const conv = [env.oda ? 'ODA ✓' : 'ODA yok', env.libredwg ? 'LibreDWG ✓' : 'LibreDWG yok'];
  $('#env').textContent = `${env.system} · ${env.cpus} çekirdek · ezdxf ${env.ezdxf} · ${conv.join(' · ')} · SHX dizini ${env.fonts.length} · CTB dizini ${env.plotStyles.length}`;
  if (!env.oda) $('#converter').value = 'libredwg';
}

async function loadFiles(selectId) {
  files = await api('/api/files');
  const ul = $('#files');
  ul.innerHTML = '';
  for (const f of files) {
    const li = document.createElement('li');
    li.innerHTML = `<div class="row"><span></span><span class="muted small"></span></div>`;
    li.querySelector('span').textContent = f.name;
    li.querySelector('.muted').textContent = f.error ? 'hata' : `${f.mb} MB`;
    li.classList.toggle('active', f.id === current?.id);
    li.onclick = () => select(f);
    ul.append(li);
  }
  if (selectId) select(files.find((f) => f.id === selectId));
}

function select(f) {
  current = f;
  layoutName = null;
  $('#work').hidden = true;
  [...$('#files').children].forEach((li, i) => li.classList.toggle('active', files[i]?.id === f?.id));
  if (!f) return;
  $('#detail').hidden = false;
  $('#detail-name').textContent = f.name;
  const info = f.info;
  $('#detail-info').innerHTML = '';
  const lines = f.error
    ? [`<span class="err">${escape(f.error)}</span>`]
    : [
        `Dönüştürücü: ${f.converter ?? 'DXF yüklendi'}${f.convertSeconds != null ? `, ${fmt(f.convertSeconds)} sn` : ''}`,
        `DXF ${fmt(f.dxfMb)} MB, okuma ${fmt(f.readSeconds)} sn`,
        `${info.version}, ${fmt(info.modelEntities, 0)} model öğesi, ${info.layers} katman`,
        `Xref: ${info.xrefs.length ? escape(info.xrefs.join(', ')) : 'yok'}`,
        `Yazı tipleri: ${escape(info.textStyles.join(', '))}`,
      ];
  $('#detail-info').innerHTML = lines.join('<br>');
  const ul = $('#layouts');
  ul.innerHTML = '';
  for (const l of info?.layouts ?? []) {
    const li = document.createElement('li');
    const done = f.renders?.[l.name]?.seconds != null;
    li.innerHTML = `<div class="row"><span></span><button></button></div><div class="muted small"></div>`;
    li.querySelector('span').textContent = l.name;
    li.querySelector('.muted').textContent =
      `${l.paper ? `${l.paper[0]}×${l.paper[1]} mm` : 'kâğıt ?'} · ${l.viewports} viewport · ${l.scale ? `1:${fmt(l.scale, 2)}` : 'ölçek ?'}${l.plotStyle ? ` · ${l.plotStyle}` : ''}`;
    const btn = li.querySelector('button');
    btn.textContent = done ? 'Aç' : 'Çiz';
    btn.onclick = async (e) => {
      e.stopPropagation();
      if (done) return openLayout(l);
      btn.disabled = true;
      btn.textContent = 'Çiziliyor…';
      try {
        current = await api(`/api/files/${current.id}/render`, {
          method: 'POST',
          body: JSON.stringify({ layout: l.name, ctb: $('#ctb').value.trim() }),
        });
        await loadFiles();
        select(current);
        openLayout(l);
      } catch (err) {
        alert(err.message);
        btn.disabled = false;
        btn.textContent = 'Çiz';
      }
    };
    li.onclick = () => done && openLayout(l);
    ul.append(li);
  }
}

function openLayout(l) {
  layoutName = l.name;
  const e = entry();
  $('#work').hidden = false;
  $('#layout-title').textContent = `${current.name} · ${l.name}`;
  $('#render-info').textContent =
    e.seconds != null
      ? `Çizim ${fmt(e.seconds)} sn · ${fmt(e.mb, 2)} MB · sayfa ${e.page?.[0]}×${e.page?.[1]} mm` +
        (e.fitRef ? ' (AutoCAD kâğıdına sığdırıldı; ölçek kalibre edilmeli)' : '') +
        (e.warnings?.length ? ` · ${e.warnings.length} uyarı: ${e.warnings.slice(0, 3).join('; ')}` : '')
      : '';
  $('#scale').value = l.scale ?? 1;
  measurements = e.measurements ?? [];
  $('#verdict').value = e.verdict ?? '';
  $('#comment').value = e.comment ?? '';
  renderMeasurements();
  renderCompare();
  showTab('ours');
}

async function showTab(name) {
  tab = name;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  const e = entry();
  const url = name === 'ours' ? e.pdf : name === 'ref' ? e.ref : e.compare?.diff;
  if (!url) {
    viewer.clear();
    return;
  }
  if (name === 'diff') await viewer.setImage(url);
  else await viewer.setPdf(url);
  viewer.lines = measurements.filter((m) => m.view === name && m.a).map((m) => ({ a: m.a, b: m.b }));
  viewer.drawOverlay();
}

viewer.onMeasure = (line) => {
  if (tab === 'diff') return;
  const pt = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y);
  measurements.push({
    label: `${measurements.length + 1}`,
    view: tab,
    paperMm: +(pt * PT_MM).toFixed(3),
    scale: Number($('#scale').value) || 1,
    expected: '',
    a: line.a,
    b: line.b,
  });
  renderMeasurements();
};

function renderMeasurements() {
  const tb = $('#measurements tbody');
  tb.innerHTML = '';
  measurements.forEach((m, i) => {
    m.measured = +(m.paperMm * m.scale).toFixed(1);
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><input data-k="label"></td><td>${m.view === 'ours' ? 'Bizim' : 'AutoCAD'}</td>
      <td>${fmt(m.paperMm, 2)}</td><td>${fmt(m.measured, 1)} <span class="muted">(1:${fmt(m.scale, 3)})</span></td>
      <td><input data-k="expected"></td>
      <td><button data-act="cal" title="Ölçeği bu ölçünün beklenen değerine göre ayarla">Kalibre et</button>
      <button data-act="del">×</button></td>`;
    tr.querySelector('[data-k=label]').value = m.label;
    tr.querySelector('[data-k=expected]').value = m.expected;
    tr.querySelectorAll('input').forEach((inp) => {
      inp.onchange = () => {
        m[inp.dataset.k] = inp.value;
        saveNotes();
      };
    });
    tr.querySelector('[data-act=del]').onclick = () => {
      measurements.splice(i, 1);
      renderMeasurements();
      showTab(tab);
      saveNotes();
    };
    tr.querySelector('[data-act=cal]').onclick = () => {
      const exp = parseFloat(String(m.expected).replace(',', '.'));
      if (!exp) return alert('Önce "Beklenen" değeri yazın');
      const s = exp / m.paperMm;
      $('#scale').value = s.toFixed(4);
      for (const x of measurements) if (x.view === m.view) x.scale = s;
      renderMeasurements();
      saveNotes();
    };
    tb.append(tr);
  });
}

function renderCompare() {
  const c = entry().compare;
  const out = $('#compare-out');
  if (!c) {
    out.textContent = entry().ref
      ? 'AutoCAD PDF yüklendi; "Karşılaştır"a basın.'
      : 'AutoCAD\'den aynı paftanın PDF çıktısını yükleyip "Karşılaştır"a basın.';
    return;
  }
  out.innerHTML = `<table><thead><tr><th>Tolerans</th><th>Kesinlik</th><th>Duyarlılık</th><th>F1</th></tr></thead><tbody>${c.scores
    .map(
      (s) =>
        `<tr><td>±${s.tolPx} px (≈${fmt(s.tolMm, 2)} mm)</td><td>${fmt(s.precision, 3)}</td><td>${fmt(s.recall, 3)}</td><td><b>${fmt(s.f1, 3)}</b></td></tr>`,
    )
    .join('')}</tbody></table>
    <p>Fark sekmesinde: <span style="color:#dc1e1e">kırmızı</span> yalnız AutoCAD'de, <span style="color:#1e5adc">mavi</span> yalnız bizde, siyah ortak.
    Kesinlik: bizim çizdiğimizin AutoCAD'de karşılığı; duyarlılık: AutoCAD'in çizdiğinin bizde karşılığı.</p>`;
}

let notesTimer;
function saveNotes() {
  clearTimeout(notesTimer);
  notesTimer = setTimeout(async () => {
    current = await api(`/api/files/${current.id}/notes`, {
      method: 'POST',
      body: JSON.stringify({
        layout: layoutName,
        measurements,
        verdict: $('#verdict').value,
        comment: $('#comment').value,
      }),
    });
  }, 300);
}

function escape(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

// --- Olaylar ---

$('#file').onchange = async (e) => {
  const file = e.currentTarget.files[0];
  if (!file) return;
  const st = $('#upload-status');
  st.textContent = `${file.name} yükleniyor ve dönüştürülüyor… (büyük dosyada dakikalar sürebilir)`;
  const t = performance.now();
  try {
    const r = await api(
      `/api/files?name=${encodeURIComponent(file.name)}&converter=${$('#converter').value}`,
      { method: 'POST', body: file },
    );
    st.textContent = r.error ? '' : `Hazır (${fmt((performance.now() - t) / 1000)} sn).`;
    await loadFiles(r.id);
  } catch (err) {
    st.innerHTML = `<span class="err">${escape(err.message)}</span>`;
  }
  e.target.value = '';
};

$('#ref-file').onchange = async (e) => {
  const file = e.currentTarget.files[0];
  if (!file || !layoutName) return;
  current = await api(`/api/files/${current.id}/reference?layout=${encodeURIComponent(layoutName)}`, {
    method: 'POST',
    body: file,
  });
  e.target.value = '';
  renderCompare();
  showTab('ref');
};

$('#refit-btn').onclick = async () => {
  const btn = $('#refit-btn');
  btn.disabled = true;
  btn.textContent = 'Çiziliyor…';
  try {
    current = await api(`/api/files/${current.id}/render`, {
      method: 'POST',
      body: JSON.stringify({ layout: layoutName, ctb: $('#ctb').value.trim(), fitRef: true }),
    });
    const l = current.info.layouts.find((x) => x.name === layoutName);
    await loadFiles();
    select(current);
    openLayout(l);
  } catch (err) {
    alert(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'AutoCAD kâğıdına göre yeniden çiz';
  }
};

$('#compare-btn').onclick = async () => {
  const btn = $('#compare-btn');
  btn.disabled = true;
  btn.textContent = 'Karşılaştırılıyor…';
  try {
    current = await api(`/api/files/${current.id}/compare`, {
      method: 'POST',
      body: JSON.stringify({ layout: layoutName }),
    });
    renderCompare();
    showTab('diff');
  } catch (err) {
    alert(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Karşılaştır';
  }
};

document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
$('#fit').onclick = () => viewer.fit();
$('#measure-btn').onclick = () => {
  viewer.measuring = !viewer.measuring;
  viewer.pending = null;
  $('#measure-btn').classList.toggle('on', viewer.measuring);
  $('#viewer').style.cursor = viewer.measuring ? 'crosshair' : '';
};
$('#scale').onchange = () => {
  // Yeni ölçek yalnızca bu görünümdeki sonraki ölçülere değil, mevcutlara da uygulanır
  const s = Number($('#scale').value) || 1;
  for (const m of measurements) if (m.view === tab) m.scale = s;
  renderMeasurements();
  saveNotes();
};
$('#verdict').onchange = saveNotes;
$('#save-notes').onclick = saveNotes;
$('#summary-btn').onclick = async () => {
  const { markdown } = await api('/api/summary');
  $('#summary-text').value = markdown;
  await navigator.clipboard?.writeText(markdown).catch(() => {});
  $('#summary-dialog').showModal();
};

await loadEnv();
await loadFiles();
