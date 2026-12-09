// BCF 2.1 / 3.0 okuma ve yazma (dilim 2.7, ADR 0018). Şemalar: buildingSMART BCF-XML
// (release_2_1, release_3_0); yazılan dosyalar yerelde xmllint ile XSD'ye karşı doğrulandı (§5.32).
import type { BcfVersion, Vec3 } from '@cde/shared';
import { XMLParser } from 'fast-xml-parser';
import { strFromU8, strToU8, Unzip, UnzipInflate, zipSync, type Zippable } from 'fflate';
import { randomUUID } from 'node:crypto';

export interface BcfDocument {
  name: string;
  bytes: Uint8Array;
}
export interface BcfComment {
  guid: string;
  date: Date;
  author: string;
  text: string;
}
export interface BcfCamera {
  position: Vec3;
  direction: Vec3;
  up: Vec3;
  fieldOfView: number;
}
export interface BcfViewpoint {
  guid: string;
  camera: BcfCamera | null;
  /** Seçili elemanların IFC GUID'leri */
  selection: string[];
  snapshot: BcfDocument | null;
}
export interface BcfTopic {
  guid: string;
  type: string;
  status: string;
  title: string;
  priority: string | null;
  index: number | null;
  labels: string[];
  creationDate: Date;
  creationAuthor: string;
  modifiedDate: Date | null;
  dueDate: string | null;
  assignedTo: string | null;
  description: string | null;
  comments: BcfComment[];
  viewpoints: BcfViewpoint[];
  documents: BcfDocument[];
}

// --- Yazma ---

const esc = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    // XML 1.0'da izin verilmeyen denetim karakterleri
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const el = (name: string, value: string | number | null | undefined) =>
  value === null || value === undefined || value === ''
    ? ''
    : `<${name}>${esc(String(value))}</${name}>`;
const xmlDoc = (body: string) => `<?xml version="1.0" encoding="UTF-8"?>\n${body}\n`;
const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');
/** Sayı: gereksiz basamaksız, bilimsel gösterimsiz */
const num = (v: number) => (Math.abs(v) < 1e-12 ? '0' : String(Math.round(v * 1e9) / 1e9));
const point = (name: string, p: Vec3) =>
  `<${name}><X>${num(p.x)}</X><Y>${num(p.y)}</Y><Z>${num(p.z)}</Z></${name}>`;
/** Topic klasöründe ek dosyası için güvenli, çakışmayan ad */
export function safeFileName(name: string, taken: Set<string>) {
  const base = (name.split(/[\\/]/).pop() ?? 'file').replace(/[^\p{L}\p{N}._ -]+/gu, '_') || 'file';
  let out = base;
  for (let i = 1; taken.has(out.toLowerCase()); i++) {
    const dot = base.lastIndexOf('.');
    out = dot > 0 ? `${base.slice(0, dot)}_${i}${base.slice(dot)}` : `${base}_${i}`;
  }
  taken.add(out.toLowerCase());
  return out;
}

function visinfo(v: BcfViewpoint, version: BcfVersion) {
  const selection = v.selection.length
    ? `<Selection>${v.selection.map((g) => `<Component IfcGuid="${esc(g)}"/>`).join('')}</Selection>`
    : '';
  // 2.1'de Visibility zorunlu; 3.0'da DefaultVisibility varsayılanı false: açıkça true
  const components = `<Components>${selection}<Visibility DefaultVisibility="true"/></Components>`;
  const c = v.camera;
  // 2.1: görüş açısı 45–60 derece
  const fov =
    version === '2.1' ? Math.min(60, Math.max(45, c?.fieldOfView ?? 60)) : (c?.fieldOfView ?? 60);
  const camera = c
    ? `<PerspectiveCamera>${point('CameraViewPoint', c.position)}${point('CameraDirection', c.direction)}${point('CameraUpVector', c.up)}<FieldOfView>${num(fov)}</FieldOfView>${version === '3.0' ? '<AspectRatio>1.6</AspectRatio>' : ''}</PerspectiveCamera>`
    : '';
  return xmlDoc(`<VisualizationInfo Guid="${v.guid}">${components}${camera}</VisualizationInfo>`);
}

/** Konular → BCF zip baytları */
export function writeBcf(topics: BcfTopic[], version: BcfVersion): Uint8Array {
  const files: Zippable = {};
  files['bcf.version'] = strToU8(
    version === '2.1'
      ? xmlDoc('<Version VersionId="2.1"><DetailedVersion>2.1</DetailedVersion></Version>')
      : xmlDoc('<Version VersionId="3.0"/>'),
  );
  const documents: { guid: string; name: string }[] = [];
  for (const t of topics) {
    const dir = t.guid;
    const taken = new Set(['markup.bcf']);
    const viewpoints = t.viewpoints.map((v, i) => {
      // 3.0'da kamera zorunlu: kamerasız bakış noktası yalnızca anlık görüntüyle yazılır
      const bcfv =
        version === '3.0' && !v.camera
          ? null
          : safeFileName(i === 0 ? 'viewpoint.bcfv' : `viewpoint-${i + 1}.bcfv`, taken);
      if (bcfv) files[`${dir}/${bcfv}`] = strToU8(visinfo(v, version));
      let snapshot: string | null = null;
      if (v.snapshot) {
        snapshot = safeFileName(v.snapshot.name, taken);
        files[`${dir}/${snapshot}`] = [v.snapshot.bytes, STORE];
      }
      return { guid: v.guid, bcfv, snapshot, index: i };
    });
    const docRefs = t.documents.map((d) => {
      if (version === '2.1') {
        const name = safeFileName(d.name, taken);
        files[`${dir}/${name}`] = [d.bytes, STORE];
        return `<DocumentReference Guid="${randomUUID()}" isExternal="false">${el('ReferencedDocument', name)}${el('Description', d.name)}</DocumentReference>`;
      }
      const guid = randomUUID();
      documents.push({ guid, name: d.name });
      files[`documents/${guid}`] = [d.bytes, STORE];
      return `<DocumentReference Guid="${randomUUID()}"><DocumentGuid>${guid}</DocumentGuid>${el('Description', d.name)}</DocumentReference>`;
    });
    const comment = (c: BcfComment) =>
      `<Comment Guid="${c.guid}">${el('Date', iso(c.date))}${el('Author', c.author || '-')}${el('Comment', c.text)}</Comment>`;
    const vpRef = (v: (typeof viewpoints)[number]) =>
      `${el('Viewpoint', v.bcfv)}${el('Snapshot', v.snapshot)}${el('Index', v.index)}`;
    const head =
      el('Title', t.title) +
      el('Priority', t.priority) +
      el('Index', t.index) +
      (version === '2.1'
        ? t.labels.map((l) => el('Labels', l)).join('')
        : t.labels.length
          ? `<Labels>${t.labels.map((l) => el('Label', l)).join('')}</Labels>`
          : '') +
      el('CreationDate', iso(t.creationDate)) +
      el('CreationAuthor', t.creationAuthor || '-') +
      (t.modifiedDate ? el('ModifiedDate', iso(t.modifiedDate)) : '') +
      (t.dueDate ? el('DueDate', `${t.dueDate}T00:00:00Z`) : '') +
      el('AssignedTo', t.assignedTo) +
      el('Description', t.description);
    const attrs = `Guid="${t.guid}" TopicType="${esc(t.type || 'Issue')}" TopicStatus="${esc(t.status || 'Open')}"`;
    const markup =
      version === '2.1'
        ? `<Markup><Topic ${attrs}>${head}${docRefs.join('')}</Topic>${t.comments.map(comment).join('')}${viewpoints.map((v) => `<Viewpoints Guid="${v.guid}">${vpRef(v)}</Viewpoints>`).join('')}</Markup>`
        : `<Markup><Topic ${attrs}>${head}${docRefs.length ? `<DocumentReferences>${docRefs.join('')}</DocumentReferences>` : ''}${t.comments.length ? `<Comments>${t.comments.map(comment).join('')}</Comments>` : ''}${viewpoints.length ? `<Viewpoints>${viewpoints.map((v) => `<ViewPoint Guid="${v.guid}">${vpRef(v)}</ViewPoint>`).join('')}</Viewpoints>` : ''}</Topic></Markup>`;
    files[`${dir}/markup.bcf`] = strToU8(xmlDoc(markup));
  }
  if (version === '3.0') {
    const list = (outer: string, inner: string, values: (string | null)[]) => {
      const uniq = [...new Set(values.filter((v): v is string => !!v))];
      return uniq.length ? `<${outer}>${uniq.map((v) => el(inner, v)).join('')}</${outer}>` : '';
    };
    files['extensions.xml'] = strToU8(
      xmlDoc(
        `<Extensions>${list(
          'TopicTypes',
          'TopicType',
          topics.map((t) => t.type),
        )}${list(
          'TopicStatuses',
          'TopicStatus',
          topics.map((t) => t.status),
        )}${list(
          'Priorities',
          'Priority',
          topics.map((t) => t.priority),
        )}${list(
          'TopicLabels',
          'TopicLabel',
          topics.flatMap((t) => t.labels),
        )}</Extensions>`,
      ),
    );
    if (documents.length)
      files['documents.xml'] = strToU8(
        xmlDoc(
          `<DocumentInfo><Documents>${documents.map((d) => `<Document Guid="${d.guid}">${el('Filename', d.name)}${el('Description', d.name)}</Document>`).join('')}</Documents></DocumentInfo>`,
        ),
      );
  }
  return zipSync(files, { level: 6 });
}

/**
 * Ekler (anlık görüntü, belge) sıkıştırılmadan yazılır: resimler zaten sıkışık, eşzamanlı sıkıştırma
 * 200 MB'ta olay döngüsünü saniyelerce kilitliyordu (2.12 bulgu 4). XML'ler sıkıştırılır.
 */
const STORE = { level: 0 } as const;

// --- Okuma ---

/**
 * Zip açılırken sınırlar (zip bombası). Başlıktaki boyut saldırganın elinde olduğundan **gerçekten
 * açılan** bayt sayılır; açma eşzamanlı olduğu için (olay döngüsü) toplam ve oran sınırı süreyi de
 * sınırlar (2.12 bulgu 2).
 */
export const BCF_UNZIP_LIMITS = {
  entryBytes: 50 * 1024 * 1024,
  totalBytes: 100 * 1024 * 1024,
  /** Girdi başına açılan / sıkıştırılmış oranı (XML ~10–20×); küçük girdiler için taban */
  ratio: 100,
  ratioFloorBytes: 1024 * 1024,
} as const;

/** Akışla açar; sınır aşılınca açmayı durdurup `BcfFormatError` fırlatır */
function unzipLimited(bytes: Uint8Array): Record<string, Uint8Array> {
  const L = BCF_UNZIP_LIMITS;
  const out: Record<string, Uint8Array> = {};
  let total = 0;
  let stop: BcfFormatError | null = null;
  const uz = new Unzip((file) => {
    if (stop || file.name.endsWith('/')) return;
    const max = Math.min(L.entryBytes, Math.max(L.ratioFloorBytes, (file.size ?? 0) * L.ratio));
    const chunks: Uint8Array[] = [];
    let size = 0;
    file.ondata = (err, data, final) => {
      if (stop) return;
      if (err) {
        stop = new BcfFormatError('The file is not a BCF (zip) file or is corrupt');
        return;
      }
      size += data.length;
      total += data.length;
      if (size > max || total > L.totalBytes) {
        stop = new BcfFormatError('The BCF file is too large when unpacked');
        stop.unzippedBytes = total;
        file.terminate();
        return;
      }
      chunks.push(data);
      if (final) {
        const buf = new Uint8Array(size);
        let o = 0;
        for (const c of chunks) {
          buf.set(c, o);
          o += c.length;
        }
        out[file.name] = buf;
      }
    };
    file.start();
  });
  uz.register(UnzipInflate);
  // Girdi küçük parçalarla verilir: tek çağrıda tüm girdi açılırsa sınır ancak sonunda görülür.
  // Deflate en çok ~1032× sıkıştırır; 16 KB girdi en çok ~16 MB çıktı üretir.
  const STEP = 16 * 1024;
  for (let i = 0; i < bytes.length && !stop; i += STEP)
    uz.push(bytes.subarray(i, i + STEP), i + STEP >= bytes.length);
  if (stop) throw stop;
  return out;
}
const GUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export class BcfFormatError extends Error {
  /** Zip sınırı aşıldığında, durana kadar açılan bayt (test ve günlük için) */
  unzippedBytes?: number;
}

const ARRAYS = new Set([
  'Comment',
  'Viewpoints',
  'ViewPoint',
  'DocumentReference',
  'Component',
  'Labels',
  'Label',
  'Document',
  'File',
]);
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: true,
  htmlEntities: false,
  // Yorumun metni de <Comment> adını taşır (Comment > Comment): o dizi yapılmaz
  isArray: (name, jpath) => ARRAYS.has(name) && !String(jpath).endsWith('Comment.Comment'),
});

type Node = Record<string, unknown>;
function parseXml(bytes: Uint8Array, what: string): Node {
  const text = strFromU8(bytes).replace(/^\uFEFF/, '');
  // DOCTYPE/ENTITY ile varlık genişletme (XXE, "billion laughs") baştan reddedilir
  if (/<!DOCTYPE|<!ENTITY/i.test(text))
    throw new BcfFormatError(`${what}: DOCTYPE is not supported`);
  try {
    return parser.parse(text) as Node;
  } catch {
    throw new BcfFormatError(`Could not read ${what}`);
  }
}
const obj = (v: unknown): Node =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Node) : {};
const arr = (v: unknown): Node[] =>
  Array.isArray(v) ? v.map(obj) : v === undefined ? [] : [obj(v)];
const text = (v: unknown): string | null => {
  if (v === undefined || v === null) return null;
  if (typeof v === 'object') {
    const t = (v as Node)['#text'];
    return t === undefined ? null : String(t);
  }
  const s = String(v).trim();
  return s === '' ? null : s;
};
const attr = (n: Node, name: string) => text(n[`@${name}`]);
const date = (v: unknown): Date | null => {
  const s = text(v);
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};
const vec = (v: unknown): Vec3 | null => {
  const n = obj(v);
  const x = Number(text(n.X));
  const y = Number(text(n.Y));
  const z = Number(text(n.Z));
  return [x, y, z].every((c) => Number.isFinite(c)) ? { x, y, z } : null;
};

export interface ParsedBcf {
  version: string;
  topics: BcfTopic[];
  /** Okunamayan konular ve dosya düzeyindeki sorunlar (Türkçe) */
  problems: string[];
}

/** BCF zip baytlarını okur; desteklenmeyen sürüm/bozuk dosyada `BcfFormatError` */
export function readBcf(bytes: Uint8Array): ParsedBcf {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipLimited(bytes);
  } catch (err) {
    if (err instanceof BcfFormatError) throw err;
    throw new BcfFormatError('The file is not a BCF (zip) file or is corrupt');
  }
  const get = (path: string) => entries[path];
  const versionFile = get('bcf.version');
  if (!versionFile) throw new BcfFormatError('bcf.version is missing; the file is not BCF');
  const version = attr(obj(parseXml(versionFile, 'bcf.version').Version), 'VersionId') ?? '';
  const v3 = version.startsWith('3.');
  if (!v3 && !version.startsWith('2.'))
    throw new BcfFormatError(
      `Unsupported BCF version (${version || '?'}); 2.1 and 3.0 are supported`,
    );

  // 3.0 belge listesi: Guid → dosya
  const docNames = new Map<string, string>();
  const docInfo = get('documents.xml');
  if (v3 && docInfo)
    for (const d of arr(
      obj(obj(parseXml(docInfo, 'documents.xml').DocumentInfo).Documents).Document,
    ))
      docNames.set(attr(d, 'Guid') ?? '', text(d.Filename) ?? 'belge');

  const problems: string[] = [];
  const topics: BcfTopic[] = [];
  const folders = Object.keys(entries)
    .filter((p) => /^[^/]+\/markup\.bcf$/i.test(p))
    .map((p) => p.split('/')[0] ?? '');
  for (const dir of folders) {
    try {
      const markup = obj(
        parseXml(get(`${dir}/markup.bcf`) ?? new Uint8Array(), `${dir}/markup.bcf`).Markup,
      );
      const t = obj(markup.Topic);
      const guid = attr(t, 'Guid') ?? '';
      if (!GUID.test(guid)) {
        problems.push(`Skipped a topic with a missing or invalid Guid: ${dir}`);
        continue;
      }
      const comments = arr(v3 ? obj(t.Comments).Comment : markup.Comment).flatMap((c) => {
        const body = text(c.Comment);
        const cg = attr(c, 'Guid');
        return body && cg && GUID.test(cg)
          ? [
              {
                guid: cg.toLowerCase(),
                date: date(c.Date) ?? new Date(0),
                author: text(c.Author) ?? '',
                text: body,
              },
            ]
          : [];
      });
      // "Viewpoints" 2.1'de yinelenen öğe olduğu için dizi okunur; 3.0'da tek kapsayıcı
      const vpNodes = v3
        ? arr(t.Viewpoints).flatMap((v) => arr(v.ViewPoint))
        : arr(markup.Viewpoints);
      const viewpoints = vpNodes.map((vp): BcfViewpoint => {
        const file = text(vp.Viewpoint);
        const snap = text(vp.Snapshot);
        let camera: BcfCamera | null = null;
        let selection: string[] = [];
        const bcfv = file ? get(`${dir}/${file}`) : undefined;
        if (bcfv) {
          const info = obj(parseXml(bcfv, `${dir}/${file}`).VisualizationInfo);
          const comps = obj(info.Components);
          selection = arr(obj(comps.Selection).Component)
            .map((c) => attr(c, 'IfcGuid'))
            .filter((g): g is string => !!g && g.length === 22);
          const cam = obj(info.PerspectiveCamera ?? info.OrthogonalCamera);
          const position = vec(cam.CameraViewPoint);
          const direction = vec(cam.CameraDirection);
          const up = vec(cam.CameraUpVector);
          if (position && direction)
            camera = {
              position,
              direction,
              up: up ?? { x: 0, y: 0, z: 1 },
              fieldOfView: Number(text(cam.FieldOfView)) || 60,
            };
        }
        const snapBytes = snap ? get(`${dir}/${snap}`) : undefined;
        return {
          guid: attr(vp, 'Guid') ?? randomUUID(),
          camera,
          selection,
          snapshot: snap && snapBytes ? { name: snap, bytes: snapBytes } : null,
        };
      });
      const documents = arr(
        v3 ? obj(t.DocumentReferences).DocumentReference : t.DocumentReference,
      ).flatMap((d): BcfDocument[] => {
        if (v3) {
          const g = text(d.DocumentGuid);
          const bytes = g ? get(`documents/${g}`) : undefined;
          return g && bytes ? [{ name: docNames.get(g) ?? text(d.Description) ?? g, bytes }] : [];
        }
        if (attr(d, 'isExternal') === 'true') return [];
        const ref = text(d.ReferencedDocument);
        if (!ref) return [];
        // Topic klasörüne göre göreli yol ("../" ve "./" çözülür, kökten dışarı çıkılmaz)
        const parts: string[] = [dir];
        for (const p of ref.replaceAll('\\', '/').split('/')) {
          if (p === '..') parts.pop();
          else if (p && p !== '.') parts.push(p);
        }
        const bytes = get(parts.join('/'));
        return bytes ? [{ name: parts.at(-1) ?? 'belge', bytes }] : [];
      });
      // 2.1: yinelenen <Labels>metin</Labels>; 3.0: <Labels><Label>metin</Label>…</Labels>
      const raw = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
      const labels = v3
        ? raw(t.Labels).flatMap((l) => raw(obj(l).Label).map(text))
        : raw(t.Labels).map(text);
      topics.push({
        guid: guid.toLowerCase(),
        type: attr(t, 'TopicType') ?? '',
        status: attr(t, 'TopicStatus') ?? '',
        title: text(t.Title) ?? '',
        priority: text(t.Priority),
        index:
          Number.isFinite(Number(text(t.Index))) && text(t.Index) ? Number(text(t.Index)) : null,
        labels: labels.filter((l): l is string => !!l),
        creationDate: date(t.CreationDate) ?? new Date(),
        creationAuthor: text(t.CreationAuthor) ?? '',
        modifiedDate: date(t.ModifiedDate),
        dueDate: date(t.DueDate)?.toISOString().slice(0, 10) ?? null,
        assignedTo: text(t.AssignedTo),
        description: text(t.Description),
        comments,
        viewpoints,
        documents,
      });
    } catch (err) {
      if (!(err instanceof BcfFormatError)) throw err;
      problems.push(err.message);
    }
  }
  return { version, topics, problems };
}
