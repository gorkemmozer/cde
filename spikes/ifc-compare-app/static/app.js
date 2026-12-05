// IFC karşılaştırma deneme uygulaması – arayüz (three.js ürünle aynı sürüm, 0.187.0).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $ = (s) => document.querySelector(s);
const STATUS = {
  added: { label: 'Eklenen', color: 0x2ca02c },
  deleted: { label: 'Silinen', color: 0xd62728 },
  modified: { label: 'Değişen', color: 0xff9f1c },
  rematched: { label: "GUID'i değişmiş", color: 0x1f77b4 },
  unchanged: { label: 'Aynı', color: 0x9aa3ad },
};
const CHECKS = [
  ['GUID', "Değişmeyen öğelerin GUID'leri korunmuş mu? (GUID'i değişmiş ve eklenen/silinen sayıları)"],
  ['Doğruluk', 'Bildiğiniz değişiklikler doğru renkte mi? (eklenen, silinen, taşınan, özelliği değişen)'],
  ['Gürültü', 'Değişmediği halde "değişen" görünen öğe var mı?'],
  ['Hız', 'Süre sunucuda arka planda yapılabilecek düzeyde mi?'],
];

async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error || res.statusText);
  return data;
}
const fmt = (n, d = 1) => (n == null ? '—' : Number(n).toLocaleString('tr-TR', { maximumFractionDigits: d }));
const esc = (s) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const show = (v) => (v == null ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

// --- 3B sahne ---

const el = $('#viewer');
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(window.devicePixelRatio);
el.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf4f5f7);
const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 50000);
camera.up.set(0, 0, 1); // IFC: Z yukarı
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xffffff, 0x667788, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(1, -2, 3);
scene.add(sun);
const root = new THREE.Group();
scene.add(root);
new ResizeObserver(() => {
  renderer.setSize(el.clientWidth, el.clientHeight);
  camera.aspect = el.clientWidth / Math.max(el.clientHeight, 1);
  camera.updateProjectionMatrix();
}).observe(el);
renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});

let run = null; // seçili karşılaştırma sonucu
let mesh = null; // { verts, index, parts }
let groups = []; // { key, mesh, ranges: [{triStart, triCount, item}] }
let selected = null; // öğe sırası
let highlight = null;
const visible = { added: true, deleted: true, modified: true, rematched: true, unchanged: true };

function clearScene() {
  for (const g of groups) {
    g.mesh.geometry.dispose();
    g.mesh.material.dispose();
  }
  root.clear();
  groups = [];
  highlight = null;
}

function material(key) {
  if (key === 'old-modified')
    return new THREE.MeshBasicMaterial({ color: 0xd62728, wireframe: true, transparent: true, opacity: 0.5 });
  const st = key.split('-')[1];
  const ghost = st === 'unchanged';
  return new THREE.MeshLambertMaterial({
    color: STATUS[st].color,
    transparent: ghost,
    opacity: ghost ? Number($('#ghost').value) : 1,
    depthWrite: !ghost,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: ghost ? 1 : 0,
  });
}

/** Parçaları (model, durum) gruplarına birleştirir; her grup bir mesh, seçim üçgen aralığından */
function buildScene() {
  clearScene();
  const byKey = new Map();
  for (const [model, i, vo, vc, io, ic] of mesh.parts) {
    const st = run.items[i].status;
    const key = `${model}-${model === 'old' && st === 'modified' ? 'modified' : st}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push({ i, vo, vc, io, ic });
  }
  for (const [key, parts] of byKey) {
    const vCount = parts.reduce((s, p) => s + p.vc, 0);
    const iCount = parts.reduce((s, p) => s + p.ic * 3, 0);
    const pos = new Float32Array(vCount * 3);
    const idx = new Uint32Array(iCount);
    const ranges = [];
    let v = 0;
    let t = 0;
    for (const p of parts) {
      pos.set(mesh.verts.subarray(p.vo * 3, (p.vo + p.vc) * 3), v * 3);
      const src = mesh.index.subarray(p.io * 3, (p.io + p.ic) * 3);
      for (let k = 0; k < src.length; k++) idx[t * 3 + k] = src[k] + v;
      ranges.push({ triStart: t, triCount: p.ic, item: p.i, vo: v, vc: p.vc });
      v += p.vc;
      t += p.ic;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, material(key));
    m.userData.key = key;
    m.renderOrder = key.endsWith('unchanged') ? 1 : 0;
    root.add(m);
    groups.push({ key, mesh: m, ranges });
  }
  applyVisibility();
  fitAll();
}

function applyVisibility() {
  for (const g of groups) {
    const st = g.key.split('-')[1];
    g.mesh.visible = visible[st] && (g.key !== 'old-modified' || $('#show-old').checked);
  }
}

function fitBox(box) {
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3());
  const r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.5);
  const dir = new THREE.Vector3(1, -1.2, 0.9).normalize();
  camera.position.copy(c).addScaledVector(dir, r / Math.sin((camera.fov * Math.PI) / 360));
  camera.near = r / 1000;
  camera.far = r * 100;
  camera.updateProjectionMatrix();
  controls.target.copy(c);
}
function fitAll() {
  const box = new THREE.Box3();
  for (const g of groups) if (g.mesh.visible) box.expandByObject(g.mesh);
  fitBox(box.isEmpty() ? new THREE.Box3().setFromObject(root) : box);
}

/** Seçili öğenin tüm parçaları (yeni ve eski) için vurgu ve sınır kutusu */
function select(i, focus) {
  selected = i;
  if (highlight) {
    highlight.geometry.dispose();
    root.remove(highlight);
    highlight = null;
  }
  const box = new THREE.Box3();
  const pos = [];
  for (const g of groups) {
    const arr = g.mesh.geometry.index.array;
    const vp = g.mesh.geometry.attributes.position.array;
    for (const r of g.ranges) {
      if (r.item !== i) continue;
      for (let k = r.triStart * 3; k < (r.triStart + r.triCount) * 3; k++) {
        const vi = arr[k];
        pos.push(vp[vi * 3], vp[vi * 3 + 1], vp[vi * 3 + 2]);
        box.expandByPoint(new THREE.Vector3(vp[vi * 3], vp[vi * 3 + 1], vp[vi * 3 + 2]));
      }
    }
  }
  if (pos.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    highlight = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.55, depthTest: false, side: THREE.DoubleSide }),
    );
    highlight.renderOrder = 10;
    root.add(highlight);
    if (focus) fitBox(box.expandByScalar(Math.max(box.getSize(new THREE.Vector3()).length() * 0.5, 1)));
  }
  renderDetail();
  document.querySelectorAll('#items li').forEach((li) => li.classList.toggle('active', Number(li.dataset.i) === i));
}

// Tıklama ile seçim (sürüklemede değil)
let down = null;
renderer.domElement.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
  const r = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  const ray = new THREE.Raycaster();
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(groups.filter((g) => g.mesh.visible).map((g) => g.mesh));
  // Saydam "aynı" öğeler arkadakini seçmeyi engellemesin: önce renkli olan
  const hit = hits.find((h) => !h.object.userData.key.endsWith('unchanged')) ?? hits[0];
  if (!hit) return;
  const g = groups.find((x) => x.mesh === hit.object);
  const tri = hit.faceIndex;
  let lo = 0;
  let hi = g.ranges.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (g.ranges[mid].triStart <= tri) lo = mid;
    else hi = mid - 1;
  }
  select(g.ranges[lo].item, false);
  document.querySelector(`#items li[data-i="${g.ranges[lo].item}"]`)?.scrollIntoView({ block: 'nearest' });
});

// --- Paneller ---

function renderFilters() {
  const c = run.counts;
  $('#filters').innerHTML = Object.entries(STATUS)
    .map(
      ([k, s]) =>
        `<label><input type="checkbox" data-st="${k}" ${visible[k] ? 'checked' : ''}/>
        <span class="dot" style="background:#${s.color.toString(16).padStart(6, '0')}"></span>${s.label} (${fmt(c[k] ?? 0, 0)})</label>`,
    )
    .join('');
  $('#filters').querySelectorAll('input').forEach((inp) => {
    inp.onchange = () => {
      visible[inp.dataset.st] = inp.checked;
      applyVisibility();
      renderItems();
    };
  });
}

function renderItems() {
  const q = $('#search').value.trim().toLocaleLowerCase('tr');
  const list = [];
  run.items.forEach((it, i) => {
    if (!visible[it.status] || it.status === 'unchanged') return;
    const text = `${it.name ?? ''} ${it.cls} ${it.guid} ${it.oldGuid ?? ''}`.toLocaleLowerCase('tr');
    if (q && !text.includes(q)) return;
    list.push([it, i]);
  });
  const shown = list.slice(0, 2000);
  $('#items').innerHTML =
    shown
      .map(
        ([it, i]) =>
          `<li data-i="${i}" class="${i === selected ? 'active' : ''}"><span class="dot" style="background:#${STATUS[it.status].color
            .toString(16)
            .padStart(6, '0')}"></span>${esc(it.name || '(adsız)')} <span class="muted small">${esc(it.cls)}${
            it.geometry ? ' · geometri' : ''
          }${it.changes.length ? ` · ${it.changes.length} bilgi` : ''}</span></li>`,
      )
      .join('') + (list.length > shown.length ? `<li class="muted small">… ${list.length - shown.length} daha (arayın)</li>` : '');
  $('#items').querySelectorAll('li[data-i]').forEach((li) => (li.onclick = () => select(Number(li.dataset.i), true)));
}

function renderDetail() {
  const it = run.items[selected];
  if (!it) return;
  const rows = it.changes
    .map((c) => `<tr><td>${esc(c.group)}</td><td>${esc(c.key)}</td><td>${esc(show(c.old))}</td><td>${esc(show(c.new))}</td></tr>`)
    .join('');
  $('#detail').className = 'small';
  $('#detail').innerHTML = `
    <div><span class="dot" style="background:#${STATUS[it.status].color.toString(16).padStart(6, '0')}"></span>
    <b>${STATUS[it.status].label}</b>${it.geometry ? ' · geometrisi değişti' : ''}</div>
    <div><b>${esc(it.name || '(adsız)')}</b> · ${esc(it.cls)}</div>
    <div class="muted">GUID ${esc(it.guid)}${it.oldGuid ? `<br>eski GUID ${esc(it.oldGuid)}` : ''}</div>
    ${rows ? `<h4>Bilgi değişiklikleri</h4><table><thead><tr><th>Küme</th><th>Ad</th><th>Eski</th><th>Yeni</th></tr></thead><tbody>${rows}</tbody></table>` : ''}`;
}

function renderChecks() {
  const saved = run.checks ?? {};
  $('#checks').innerHTML = CHECKS.map(
    ([k, q]) => `<label class="small">${esc(q)}<select data-k="${k}">
      <option value="">—</option><option>Evet</option><option>Kısmen</option><option>Hayır</option></select></label>`,
  ).join('');
  $('#checks').querySelectorAll('select').forEach((s) => {
    s.value = saved[s.dataset.k] ?? '';
    s.onchange = saveNotes;
  });
  $('#verdict').value = run.verdict ?? '';
  $('#comment').value = run.comment ?? '';
}

async function saveNotes() {
  if (!run) return;
  const checks = {};
  $('#checks').querySelectorAll('select').forEach((s) => s.value && (checks[s.dataset.k] = s.value));
  run.checks = checks;
  run.verdict = $('#verdict').value;
  run.comment = $('#comment').value;
  await api(`/api/runs/${run.id}/notes`, {
    method: 'POST',
    body: JSON.stringify({ checks, verdict: run.verdict, comment: run.comment }),
  });
  loadRuns();
}

async function openRun(id) {
  const r = await api(`/api/runs/${id}`);
  if (r.status !== 'done') {
    $('#run-log').textContent = [...(r.log ?? []), r.error ? `HATA: ${r.error}` : ''].join('\n');
    return;
  }
  run = r;
  selected = null;
  $('#work').hidden = false;
  $('#run-title').textContent = `${r.aName} → ${r.bName}`;
  $('#run-info').textContent =
    `Toplam ${fmt(r.totalSeconds)} sn (geometri ${fmt(r.a.geometrySeconds)} + ${fmt(r.b.geometrySeconds)} sn) · ` +
    `${fmt(r.b.elements, 0)} öğe · geometrisi değişen ${r.geometryChanged}, bilgisi değişen ${r.infoChanged} · ` +
    `görüntüleyici verisi ${fmt(r.mesh.mb, 1)} MB · ${r.b.app ?? ''}`;
  $('#detail').className = 'small muted';
  $('#detail').textContent = 'Bir öğe seçin (listeden ya da modelde tıklayarak).';
  renderFilters();
  renderItems();
  renderChecks();
  document.querySelectorAll('#runs li').forEach((li) => li.classList.toggle('active', li.dataset.id === id));
  if (!r.mesh.url) return clearScene();
  const t = performance.now();
  const buf = await (await fetch(r.mesh.url)).arrayBuffer();
  mesh = {
    verts: new Float32Array(buf, 0, r.mesh.vertexFloats),
    index: new Uint32Array(buf, r.mesh.vertexFloats * 4, r.mesh.indexCount),
    parts: r.mesh.parts,
  };
  buildScene();
  $('#run-info').textContent += ` · yükleme ${fmt((performance.now() - t) / 1000)} sn`;
}

async function loadRuns() {
  const runs = await api('/api/runs');
  $('#runs').innerHTML = runs
    .map(
      (r) =>
        `<li data-id="${esc(r.id)}" class="${r.id === run?.id ? 'active' : ''}">${esc(r.aName)} → ${esc(r.bName)}<br>
        <span class="muted small">${
          r.status === 'running'
            ? 'çalışıyor…'
            : r.status === 'error'
              ? 'hata'
              : `${Object.entries(r.counts ?? {})
                  .filter(([k]) => k !== 'unchanged')
                  .map(([k, n]) => `${STATUS[k].label.toLocaleLowerCase('tr')} ${n}`)
                  .join(', ')}${r.verdict ? ' · ✓' : ''}`
        }</span></li>`,
    )
    .join('');
  $('#runs').querySelectorAll('li').forEach((li) => (li.onclick = () => openRun(li.dataset.id)));
}

async function upload(file) {
  return api(`/api/files?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file });
}

$('#run-btn').onclick = async () => {
  const a = $('#file-a').files[0];
  const b = $('#file-b').files[0];
  if (!a || !b) return alert('İki IFC dosyası seçin');
  const btn = $('#run-btn');
  btn.disabled = true;
  const logEl = $('#run-log');
  try {
    logEl.textContent = 'Yükleniyor…';
    const [fa, fb] = [await upload(a), await upload(b)];
    const job = await api('/api/runs', { method: 'POST', body: JSON.stringify({ a: fa.id, b: fb.id }) });
    loadRuns();
    for (;;) {
      await new Promise((r) => setTimeout(r, 1500));
      const st = await api(`/api/runs/${job.id}`).catch((e) => ({ status: 'error', error: e.message }));
      logEl.textContent = (st.log ?? []).join('\n') + (st.error ? `\nHATA: ${st.error}` : '');
      if (st.status !== 'running') {
        await loadRuns();
        if (st.status === 'done') await openRun(job.id);
        break;
      }
    }
  } catch (e) {
    logEl.textContent = `HATA: ${e.message}`;
  } finally {
    btn.disabled = false;
  }
};
$('#search').oninput = renderItems;
$('#show-old').onchange = applyVisibility;
$('#ghost').oninput = () => {
  for (const g of groups) if (g.key.endsWith('unchanged')) g.mesh.material.opacity = Number($('#ghost').value);
};
$('#fit').onclick = fitAll;
$('#verdict').onchange = saveNotes;
$('#save-notes').onclick = saveNotes;
$('#summary-btn').onclick = async () => {
  const { markdown } = await api('/api/summary');
  $('#summary-text').value = markdown;
  await navigator.clipboard?.writeText(markdown).catch(() => {});
  $('#summary-dialog').showModal();
};

const env = await api('/api/env');
$('#env').textContent = `${env.system} · ${env.cpus} çekirdek · Python ${env.python} · ifcopenshell ${env.ifcopenshell}`;
await loadRuns();
