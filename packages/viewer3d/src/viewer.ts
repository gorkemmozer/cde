import * as OBC from '@thatopen/components';
import * as OBF from '@thatopen/components-front';
import * as FRAGS from '@thatopen/fragments';
import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { robustBounds } from './fit.js';

/**
 * Issue işareti (APC Tasarım Sistemi 2, IssueMarker): sivri köşeli etiket, mono numara, beyaz kenar.
 * Renk duruma göre çağırandan gelir; yazı tipi sayfanın `--font-mono` token'ı.
 */
const MARKER_STYLE =
  'box-sizing:border-box;min-width:26px;height:24px;padding:0 6px;border-radius:7px 7px 7px 2px;' +
  'border:2px solid #fff;color:#fff;font:600 12px/1 var(--font-mono, ui-monospace, monospace);' +
  'text-shadow:0 0 2px rgba(0,0,0,.55);filter:drop-shadow(0 1px 2px rgba(0,0,0,.3));cursor:pointer;';

/** `place`: tıklanan yüzeye Issue yerleştirme (dilim 2.4b) */
export type Tool = 'select' | 'length' | 'area' | 'angle' | 'clip' | 'place';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
export interface CameraView {
  position: Vec3;
  target: Vec3;
}
/** Modeldeki Issue pini: dünya koordinatındaki noktaya bağlı etiket */
export interface Pin3d {
  id: string;
  point: Vec3;
  label: string;
  color: string;
  dimmed?: boolean;
  title?: string;
}
export interface Placement3d {
  point: Vec3;
  camera: CameraView;
  /** Tıklanan IFC elemanının GlobalId'si */
  guid: string | null;
}

export interface PropertyGroup {
  name: string;
  properties: { name: string; value: string }[];
}

export interface Selection {
  modelId: string;
  localId: number;
  category: string | null;
  name: string | null;
  guid: string | null;
  tag: string | null;
  attributes: { name: string; value: string }[];
  groups: PropertyGroup[];
}

export interface CategoryInfo {
  name: string;
  count: number;
  visible: boolean;
}

export interface Viewer3d {
  loadModel(id: string, data: ArrayBuffer): Promise<void>;
  fit(): Promise<void>;
  categories(): Promise<CategoryInfo[]>;
  setCategoryVisible(category: string, visible: boolean): Promise<void>;
  setTool(tool: Tool): void;
  /** Tamamlanmış ölçü değerleri (m, m², °) */
  measurements(): { kind: 'length' | 'area' | 'angle'; value: number }[];
  clearMeasurements(): void;
  clearClips(): void;
  /** Ekran pikselindeki elemanı seçer (aracın "select" olması gerekmez) */
  pickAt(clientX: number, clientY: number): Promise<Selection | null>;
  /** Ekran pikselindeki yüzey noktası, o anki kamera ve eleman (yerleştirme) */
  placeAt(clientX: number, clientY: number): Promise<Placement3d | null>;
  setPins(pins: Pin3d[]): void;
  getCamera(): CameraView;
  setCamera(view: CameraView): Promise<void>;
  /**
   * Yüklü modelin koordinatları (`getCoordinates()`): görüntüleyici = web-ifc + bu öteleme (BCF,
   * `viewerToIfc`). Model yoksa null.
   */
  coordinates(): Promise<number[] | null>;
  /** IFC GUID'li elemanın kutusunun merkezi (BCF içe aktarma yerleşimi); yoksa null */
  elementPoint(guid: string): Promise<Vec3 | null>;
  /** O anki görüntünün ortasındaki yüzey noktası (seçili elemanı olmayan BCF konusu) */
  centerPoint(): Promise<Vec3 | null>;
  dispose(): void;
}

export interface Viewer3dOptions {
  /** `@thatopen/fragments/worker` dosyasının URL'si (Vite: `?url`) */
  workerUrl: string;
  onSelect?: (selection: Selection | null) => void;
  onMeasure?: () => void;
  /** `place` aracında tıklanan nokta */
  onPlace?: (placement: Placement3d) => void;
  onPinClick?: (id: string) => void;
}

const SELECTION_COLOR: FRAGS.MaterialDefinition = {
  color: new THREE.Color('#1c7ed6'),
  renderedFaces: FRAGS.RenderedFaces.TWO,
  opacity: 1,
  transparent: false,
};

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const valueOf = (attr: unknown) =>
  attr && typeof attr === 'object' && 'value' in attr
    ? (attr as { value: unknown }).value
    : undefined;

/** That Open öğe verisini sade özellik gruplarına çevirir (IsDefinedBy → Pset/Qto). */
function toSelection(modelId: string, localId: number, data: Record<string, unknown>): Selection {
  const attributes = Object.entries(data)
    .filter(([k, v]) => !k.startsWith('_') && !Array.isArray(v) && valueOf(v) !== undefined)
    .map(([name, v]) => ({ name, value: str(valueOf(v)) }));
  const groups: PropertyGroup[] = [];
  for (const set of (data.IsDefinedBy as Record<string, unknown>[] | undefined) ?? []) {
    const props =
      ((set.HasProperties ?? set.Quantities) as Record<string, unknown>[] | undefined) ?? [];
    groups.push({
      name: str(valueOf(set.Name)) || 'Properties',
      properties: props.map((p) => ({
        name: str(valueOf(p.Name)),
        value: str(
          valueOf(p.NominalValue) ??
            valueOf(p.LengthValue) ??
            valueOf(p.AreaValue) ??
            valueOf(p.VolumeValue) ??
            valueOf(p.WeightValue) ??
            valueOf(p.CountValue),
        ),
      })),
    });
  }
  return {
    modelId,
    localId,
    category: str(valueOf(data._category)) || null,
    name: str(valueOf(data.Name)) || null,
    guid: str(valueOf(data._guid)) || null,
    tag: str(valueOf(data.Tag)) || null,
    attributes,
    groups,
  };
}

export function createViewer3d(container: HTMLElement, opts: Viewer3dOptions): Viewer3d {
  const components = new OBC.Components();
  const world = components
    .get(OBC.Worlds)
    .create<OBC.SimpleScene, OBC.OrthoPerspectiveCamera, OBF.RendererWith2D>();
  world.scene = new OBC.SimpleScene(components);
  world.scene.setup();
  world.scene.three.background = new THREE.Color('#f1f3f5');
  // 2D katman: ölçü etiketleri CSS2D nesneleri (SimpleRenderer yalnızca 3B çizer)
  world.renderer = new OBF.RendererWith2D(components, container);
  world.renderer.showLogo = false;
  world.camera = new OBC.OrthoPerspectiveCamera(components);
  components.init();
  components.get(OBC.Grids).create(world);

  const fragments = components.get(OBC.FragmentsManager);
  fragments.init(opts.workerUrl);
  world.camera.controls.addEventListener('rest', () => void fragments.core.update(true));
  fragments.list.onItemSet.add(({ value: model }) => {
    model.useCamera(world.camera.three);
    world.scene.three.add(model.object);
    void fragments.core.update(true);
  });

  const caster = components.get(OBC.Raycasters).get(world);
  const snapping = [FRAGS.SnappingClass.POINT, FRAGS.SnappingClass.LINE];
  const measures = {
    length: components.get(OBF.LengthMeasurement),
    area: components.get(OBF.AreaMeasurement),
    angle: components.get(OBF.AngleMeasurement),
  };
  for (const m of Object.values(measures)) {
    m.world = world;
    m.snappings = snapping;
    m.enabled = false;
    m.list.onItemAdded.add(() => opts.onMeasure?.());
  }
  // Sahnedeki ölçü etiketleri Türkçe sayı biçiminde (5,74)
  const trNumber = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });
  OBF.Measurement.valueFormatter = (value) => trNumber.format(value);
  const clipper = components.get(OBC.Clipper);
  clipper.enabled = false;

  const hidden = new Set<string>();
  let tool: Tool = 'select';
  let selected: { modelId: string; localId: number } | null = null;

  const toNdc = (clientX: number, clientY: number) => {
    const r = container.getBoundingClientRect();
    return new THREE.Vector2(
      ((clientX - r.left) / r.width) * 2 - 1,
      -((clientY - r.top) / r.height) * 2 + 1,
    );
  };

  async function clearSelection() {
    if (selected) await fragments.list.get(selected.modelId)?.resetHighlight([selected.localId]);
    selected = null;
  }

  async function pickAt(clientX: number, clientY: number): Promise<Selection | null> {
    // castRay, Fragments isabetinde three.js Intersection'a localId ve fragments ekler
    const hit = (await caster.castRay({ position: toNdc(clientX, clientY) })) as
      (THREE.Intersection & { localId?: number; fragments?: FRAGS.FragmentsModel }) | null;
    await clearSelection();
    const model = hit?.fragments;
    const localId = hit?.localId;
    if (!model || localId === undefined) {
      await fragments.core.update(true);
      return null;
    }
    const [data] = await model.getItemsData([localId], {
      attributesDefault: true,
      relations: {
        IsDefinedBy: { attributes: true, relations: true },
        IsTypedBy: { attributes: true, relations: false },
      },
    });
    await model.highlight([localId], SELECTION_COLOR);
    await fragments.core.update(true);
    selected = { modelId: model.modelId, localId };
    return toSelection(model.modelId, localId, (data ?? {}) as Record<string, unknown>);
  }

  const v3 = (v: THREE.Vector3): Vec3 => ({ x: v.x, y: v.y, z: v.z });
  function getCamera(): CameraView {
    const position = new THREE.Vector3();
    const target = new THREE.Vector3();
    world.camera.controls.getPosition(position);
    world.camera.controls.getTarget(target);
    return { position: v3(position), target: v3(target) };
  }

  async function placeAt(clientX: number, clientY: number): Promise<Placement3d | null> {
    const hit = (await caster.castRay({ position: toNdc(clientX, clientY) })) as
      (THREE.Intersection & { localId?: number; fragments?: FRAGS.FragmentsModel }) | null;
    if (!hit) return null;
    let guid: string | null = null;
    if (hit.fragments && hit.localId !== undefined) {
      const [data] = await hit.fragments.getItemsData([hit.localId], { attributesDefault: true });
      guid = str(valueOf((data as Record<string, unknown> | undefined)?._guid)) || null;
    }
    return { point: v3(hit.point), camera: getCamera(), guid };
  }

  // Pinler: dünya noktasına bağlı CSS2D etiketleri (ölçü etiketleriyle aynı 2B katman)
  let pinObjects: CSS2DObject[] = [];
  function setPins(pins: Pin3d[]) {
    for (const o of pinObjects) {
      o.element.remove();
      o.removeFromParent();
    }
    pinObjects = pins.map((p) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = p.label;
      el.title = p.title ?? p.label;
      el.setAttribute('aria-label', p.title ?? p.label);
      el.dataset.pin = p.id;
      // 2B katman tıklamayı geçirmez (pointer-events:none); pin kendi üzerinde açar.
      // İğne: alt-orta nokta yüzeydeki noktayı gösterir
      el.style.cssText =
        `pointer-events:auto;${MARKER_STYLE}background:${p.color};` +
        `opacity:${p.dimmed ? 0.45 : 1}`;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        opts.onPinClick?.(p.id);
      });
      const obj = new CSS2DObject(el);
      // CSS2DRenderer `transform`'u her karede kendisi yazar; bağlantı noktası `center` ile:
      // (0.5, 1) = alt-orta yüzeydeki noktada
      obj.center.set(0.5, 1);
      obj.position.set(p.point.x, p.point.y, p.point.z);
      world.scene.three.add(obj);
      return obj;
    });
  }

  const onClick = (e: MouseEvent) => {
    if (tool === 'place') {
      void placeAt(e.clientX, e.clientY).then((p) => p && opts.onPlace?.(p));
      return;
    }
    if (tool !== 'select') return;
    void pickAt(e.clientX, e.clientY).then((s) => opts.onSelect?.(s));
  };
  const onDblClick = () => {
    if (tool === 'length' || tool === 'area' || tool === 'angle') void measures[tool].create();
    else if (tool === 'clip') void clipper.create(world);
  };
  container.addEventListener('click', onClick);
  container.addEventListener('dblclick', onDblClick);

  return {
    async loadModel(id, data) {
      await fragments.core.load(data, { modelId: id });
      await this.fit();
    },
    async fit() {
      const boxes: THREE.Box3[] = [];
      for (const model of fragments.list.values()) boxes.push(...(await model.getBoxes()));
      const box = robustBounds(boxes);
      if (!box.isEmpty()) await world.camera.controls.fitToBox(box, false);
      await fragments.core.update(true);
    },
    async categories() {
      const counts = new Map<string, number>();
      for (const model of fragments.list.values()) {
        // Yalnızca geometrisi olan kategoriler (IFCPROPERTYSET, IFCSIUNIT … listelenmez)
        const geometric = new Set(
          (await model.getItemsWithGeometryCategories()).filter((c): c is string => !!c),
        );
        const byCat = await model.getItemsOfCategories([/.*/]);
        for (const [cat, ids] of Object.entries(byCat)) {
          if (geometric.has(cat)) counts.set(cat, (counts.get(cat) ?? 0) + ids.length);
        }
      }
      return [...counts.entries()]
        .map(([name, count]) => ({ name, count, visible: !hidden.has(name) }))
        .sort((a, b) => b.count - a.count);
    },
    async setCategoryVisible(category, visible) {
      for (const model of fragments.list.values()) {
        const ids =
          (await model.getItemsOfCategories([new RegExp(`^${category}$`)]))[category] ?? [];
        if (ids.length) await model.setVisible(ids, visible);
      }
      if (visible) hidden.delete(category);
      else hidden.add(category);
      await fragments.core.update(true);
    },
    setTool(next) {
      tool = next;
      for (const [kind, m] of Object.entries(measures)) m.enabled = kind === next;
      clipper.enabled = next === 'clip';
    },
    measurements() {
      const out: { kind: 'length' | 'area' | 'angle'; value: number }[] = [];
      for (const [kind, m] of Object.entries(measures) as [
        keyof typeof measures,
        (typeof measures)[keyof typeof measures],
      ][]) {
        for (const item of m.list)
          out.push({ kind, value: Number((item as { value?: number }).value ?? 0) });
      }
      return out;
    },
    clearMeasurements() {
      for (const m of Object.values(measures)) m.list.clear();
    },
    clearClips() {
      clipper.deleteAll();
    },
    pickAt,
    placeAt,
    setPins,
    getCamera,
    async setCamera(view) {
      const { position: p, target: t } = view;
      await world.camera.controls.setLookAt(p.x, p.y, p.z, t.x, t.y, t.z, true);
      await fragments.core.update(true);
    },
    async coordinates() {
      const [model] = fragments.list.values();
      return model ? model.getCoordinates() : null;
    },
    async elementPoint(guid) {
      for (const model of fragments.list.values()) {
        const [localId] = await model.getLocalIdsByGuids([guid]);
        if (localId === null || localId === undefined) continue;
        const box = await model.getMergedBox([localId]);
        if (box.isEmpty()) continue;
        return v3(box.getCenter(new THREE.Vector3()));
      }
      return null;
    },
    async centerPoint() {
      const hit = (await caster.castRay({
        position: new THREE.Vector2(0, 0),
      })) as THREE.Intersection | null;
      return hit ? v3(hit.point) : null;
    },
    dispose() {
      setPins([]);
      container.removeEventListener('click', onClick);
      container.removeEventListener('dblclick', onDblClick);
      components.dispose();
    },
  };
}
