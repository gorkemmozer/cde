import * as THREE from 'three';
import * as OBC from '@thatopen/components';
import * as OBF from '@thatopen/components-front';
import * as FRAGS from '@thatopen/fragments';

const hud = document.getElementById('hud');
const log = (s) => { hud.textContent += s + '\n'; console.log(s); };
const container = document.getElementById('viewer');

const components = new OBC.Components();
const worlds = components.get(OBC.Worlds);
const world = worlds.create();
world.scene = new OBC.SimpleScene(components);
world.scene.setup();
world.scene.three.background = new THREE.Color(0xf0f0f0);
world.renderer = new OBC.SimpleRenderer(components, container);
world.camera = new OBC.OrthoPerspectiveCamera(components);
components.init();
components.get(OBC.Grids).create(world);

const fragments = components.get(OBC.FragmentsManager);
fragments.init('/fragments-worker.mjs');
world.camera.controls.addEventListener('rest', () => fragments.core.update(true));
fragments.list.onItemSet.add(({ value: model }) => {
  model.useCamera(world.camera.three);
  world.scene.three.add(model.object);
  fragments.core.update(true);
});

// FPS sayacı
let frames = 0;
world.renderer.onAfterUpdate.add(() => frames++);

const api = (window.spike = { components, world, fragments, FRAGS, THREE, OBC, OBF });

api.load = async (name) => {
  const t0 = performance.now();
  const buf = await (await fetch(`/out/${name}.frag`)).arrayBuffer();
  const tFetch = performance.now();
  const model = await fragments.core.load(buf, { modelId: name });
  await fragments.core.update(true);
  const tLoad = performance.now();
  // Kamerayı modele sığdır
  const box = new THREE.Box3().setFromObject(model.object);
  await world.camera.controls.fitToBox(box, false);
  await fragments.core.update(true);
  const ids = await model.getItemsIdsWithGeometry();
  const res = { fetchMs: tFetch - t0, loadMs: tLoad - tFetch, itemsWithGeometry: ids.length, box: { min: box.min.toArray(), max: box.max.toArray() } };
  log(`${name}: indirme ${res.fetchMs.toFixed(0)} ms, yükleme ${res.loadMs.toFixed(0)} ms, ${ids.length} eleman`);
  api.model = model;
  return res;
};

api.fps = async (ms = 3000) => {
  // Kamerayı döndürürken FPS ölç
  frames = 0;
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    world.camera.controls.rotate(0.02, 0, false);
    await new Promise((r) => requestAnimationFrame(r));
  }
  return (frames * 1000) / (performance.now() - t0);
};

// Ekran koordinatından eleman seç ve özelliklerini getir
api.pick = async (x, y) => {
  const caster = components.get(OBC.Raycasters).get(world);
  const mouse = new THREE.Vector2((x / container.clientWidth) * 2 - 1, -(y / container.clientHeight) * 2 + 1);
  const hit = await caster.castRay({ position: mouse });
  if (!hit) return null;
  const [data] = await hit.fragments.getItemsData([hit.localId], {
    attributesDefault: true,
    relations: { IsDefinedBy: { attributes: true, relations: true }, IsTypedBy: { attributes: true, relations: false } },
  });
  return { localId: hit.localId, point: hit.point.toArray(), category: data?._category?.value, name: data?.Name?.value, tag: data?.Tag?.value, guid: data?._guid?.value, psets: (data?.IsDefinedBy ?? []).map((p) => p.Name?.value) };
};

// Snap: imlecin altındaki eleman üzerinde en yakın köşe/kenar
api.snap = async (x, y, classes) => {
  const caster = components.get(OBC.Raycasters).get(world);
  const position = new THREE.Vector2((x / container.clientWidth) * 2 - 1, -(y / container.clientHeight) * 2 + 1);
  const raw = await caster.castRay({ position });
  const hit = await caster.castRay({ position, snappingClasses: classes });
  if (!hit) return null;
  return { localId: hit.localId, snap: hit.snappingClass, raw: raw?.point.toArray().map((v) => +v.toFixed(3)), snapped: hit.point.toArray().map((v) => +v.toFixed(3)) };
};

// Uzunluk ölçüsü aracı (fare ile; snap: nokta + çizgi)
const lengths = components.get(OBF.LengthMeasurement);
lengths.world = world;
lengths.snappings = [FRAGS.SnappingClass.POINT, FRAGS.SnappingClass.LINE];
lengths.enabled = true;
api.lengths = lengths;
container.addEventListener('dblclick', () => lengths.create());

// Kesit düzlemi
const clipper = components.get(OBC.Clipper);
api.clip = (y) => clipper.createFromNormalAndCoplanarPoint(world, new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, y, 0));

window.spikeReady = true;
log('hazır');

// Elemanın sınır kutusu boyutları (mm)
api.dims = async (localId) => {
  const box = await api.model.getMergedBox([localId]);
  const s = box.getSize(new THREE.Vector3()).toArray().map((v) => Math.round(v * 1000));
  return s.sort((a, b) => a - b);
};
