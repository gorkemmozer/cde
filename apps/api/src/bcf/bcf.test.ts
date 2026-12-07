import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  BCF_UNZIP_LIMITS,
  BcfFormatError,
  readBcf,
  safeFileName,
  writeBcf,
  type BcfTopic,
} from './bcf.js';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
const topic = (over: Partial<BcfTopic> = {}): BcfTopic => ({
  guid: '0193a5b0-0000-7000-8000-000000000001',
  type: 'Eksik iş',
  status: 'Open',
  title: 'Kiriş <B-12> & "bağlantı"',
  priority: 'High',
  index: 7,
  labels: ['Kalite'],
  creationDate: new Date('2026-12-01T10:00:00Z'),
  creationAuthor: 'ali@ornek.test',
  modifiedDate: null,
  dueDate: '2026-12-31',
  assignedTo: 'ayse@ornek.test',
  description: 'Çok satırlı\naçıklama: ğüşıöç',
  comments: [
    {
      guid: '0193a5b0-0000-7000-8000-0000000000c1',
      date: new Date('2026-12-02T08:00:00Z'),
      author: 'Mert',
      text: 'Kontrol edildi',
    },
  ],
  viewpoints: [
    {
      guid: '0193a5b0-0000-7000-8000-0000000000f1',
      camera: {
        position: { x: 1.5, y: -2, z: 3.25 },
        direction: { x: 0, y: 1, z: 0 },
        up: { x: 0, y: 0, z: 1 },
        fieldOfView: 75,
      },
      selection: ['0HjntPLoH2bhHmY2o29xU$'],
      snapshot: { name: 'snapshot.png', bytes: PNG },
    },
  ],
  documents: [{ name: 'rapor.pdf', bytes: strToU8('%PDF-1.4') }],
  ...over,
});

describe('BCF yazma ve okuma', () => {
  for (const version of ['2.1', '3.0'] as const) {
    it(`${version}: gidiş-dönüş alanları korur`, () => {
      const zip = writeBcf([topic()], version);
      const { version: v, topics, problems } = readBcf(zip);
      expect(v).toBe(version);
      expect(problems).toEqual([]);
      const t = topics[0];
      expect(t).toMatchObject({
        guid: topic().guid,
        title: 'Kiriş <B-12> & "bağlantı"',
        type: 'Eksik iş',
        status: 'Open',
        priority: 'High',
        index: 7,
        labels: ['Kalite'],
        dueDate: '2026-12-31',
        assignedTo: 'ayse@ornek.test',
        description: 'Çok satırlı\naçıklama: ğüşıöç',
      });
      expect(t?.comments).toEqual(topic().comments);
      expect(t?.viewpoints[0]?.selection).toEqual(['0HjntPLoH2bhHmY2o29xU$']);
      expect(t?.viewpoints[0]?.camera?.position).toEqual({ x: 1.5, y: -2, z: 3.25 });
      expect(t?.viewpoints[0]?.snapshot?.bytes).toEqual(PNG);
      expect(t?.documents.map((d) => d.name)).toEqual(['rapor.pdf']);
      // 2.1: görüş açısı 45–60'a sıkıştırılır
      expect(t?.viewpoints[0]?.camera?.fieldOfView).toBe(version === '2.1' ? 60 : 75);
    });
  }

  it('3.0: yorumlar ve bakış noktaları Topic içinde, extensions.xml var', () => {
    const files = unzipSync(writeBcf([topic()], '3.0'));
    expect(Object.keys(files)).toContain('extensions.xml');
    const markup = new TextDecoder().decode(files[`${topic().guid}/markup.bcf`]);
    expect(markup).toMatch(/<Topic [^>]*>.*<Comments>.*<Viewpoints><ViewPoint /s);
    expect(new TextDecoder().decode(files[`${topic().guid}/viewpoint.bcfv`])).toContain(
      'DefaultVisibility="true"',
    );
  });

  it('kamerasız ve seçimsiz konu da yazılır; kimliği bozuk konu atlanır', () => {
    const zip = writeBcf([topic({ viewpoints: [], comments: [], documents: [] })], '2.1');
    const files = unzipSync(zip);
    files['bozuk/markup.bcf'] = strToU8(
      '<?xml version="1.0"?><Markup><Topic Guid="x"><Title>A</Title></Topic></Markup>',
    );
    const r = readBcf(zipSync(files));
    expect(r.topics).toHaveLength(1);
    expect(r.problems[0]).toContain('bozuk');
  });

  it('desteklenmeyen sürüm, zip olmayan dosya ve DOCTYPE reddedilir', () => {
    const v1 = zipSync({ 'bcf.version': strToU8('<Version VersionId="1.0"/>') });
    expect(() => readBcf(v1)).toThrow(/Desteklenmeyen BCF sürümü/);
    expect(() => readBcf(strToU8('düz metin'))).toThrow(BcfFormatError);
    const evil = zipSync({
      'bcf.version': strToU8('<!DOCTYPE a [<!ENTITY x "y">]><Version VersionId="2.1"/>'),
    });
    expect(() => readBcf(evil)).toThrow(/DOCTYPE/);
  });

  it('ekler sıkıştırılmadan, XML sıkıştırılarak yazılır (2.12 bulgu 4)', () => {
    const zip = writeBcf([topic()], '3.0');
    const methods = new Map<string, number>();
    unzipSync(zip, {
      filter: (f) => {
        methods.set(f.name, f.compression);
        return false;
      },
    });
    const binary = [...methods].filter(([n]) => n.startsWith('documents/') || n.endsWith('.png'));
    expect(binary.length).toBeGreaterThan(0);
    expect(binary.every(([, m]) => m === 0)).toBe(true);
    expect([...methods].filter(([n]) => n.endsWith('.bcf')).every(([, m]) => m === 8)).toBe(true);
  });

  it('zip bombası: başlıktaki sahte boyuta rağmen açma sınırda durur (2.12 bulgu 2)', () => {
    // 300 MB sıfır; başlıklarda açılmış boyut 10 bayt diye yazılır
    const z = zipSync(
      { 'bcf.version': new Uint8Array(10), 'a/markup.bcf': new Uint8Array(300 * 1024 * 1024) },
      { level: 1 },
    );
    const dv = new DataView(z.buffer, z.byteOffset, z.byteLength);
    for (let i = 0; i < z.length - 4; i++) {
      const sig = dv.getUint32(i, true);
      if (sig === 0x02014b50) dv.setUint32(i + 24, 10, true);
      if (sig === 0x04034b50) dv.setUint32(i + 22, 10, true);
    }
    let err: unknown;
    try {
      readBcf(z);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(BcfFormatError);
    expect((err as BcfFormatError).message).toContain('çok büyük');
    // Durana kadar açılan: girdi sınırı + en çok bir parçanın çıktısı (~16 MB)
    expect((err as BcfFormatError).unzippedBytes).toBeLessThanOrEqual(
      BCF_UNZIP_LIMITS.entryBytes + 20 * 1024 * 1024,
    );
  }, 30_000);

  it('2.1 belge yolu topic klasörünün dışına çıkamaz', () => {
    const files = unzipSync(writeBcf([topic({ documents: [] })], '2.1'));
    const dir = topic().guid;
    const markup = new TextDecoder()
      .decode(files[`${dir}/markup.bcf`])
      .replace(
        '</Topic>',
        '<DocumentReference isExternal="false"><ReferencedDocument>../../../etc/passwd</ReferencedDocument></DocumentReference></Topic>',
      );
    files[`${dir}/markup.bcf`] = strToU8(markup);
    expect(readBcf(zipSync(files)).topics[0]?.documents).toEqual([]);
  });

  it('dosya adları güvenli ve çakışmasız', () => {
    const taken = new Set<string>(['markup.bcf']);
    expect(safeFileName('../a/b/rapor.pdf', taken)).toBe('rapor.pdf');
    expect(safeFileName('RAPOR.pdf', taken)).toBe('RAPOR_1.pdf');
    expect(safeFileName('markup.bcf', taken)).toBe('markup_1.bcf');
  });
});
