import { describe, expect, it } from 'vitest';
import {
  bcfPriorityToIssue,
  bcfStatusToIssue,
  cameraFromBcf,
  cameraToBcf,
  ifcToViewer,
  viewerToIfc,
} from './bcf.js';

// BULGARYBAR örneği (roadmap §5.32): eleman #123 IFC yerleşimi (-0,5; 11,65) m; Fragments konumu
// (0,15; -1,985; -8,1); modelin koordinatları (0,65; -4,56; 3,55)
const C = [0.65, -4.56, 3.55, 1, 0, 0, 0, 1, 0];
const close = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
  expect(a.z).toBeCloseTo(b.z, 6);
};

describe('koordinat dönüşümü', () => {
  it('görüntüleyici ↔ IFC dünya (ölçülen örnek)', () => {
    const ifc = viewerToIfc({ x: 0.15, y: -1.985, z: -8.1 }, C);
    close(ifc, { x: -0.5, y: 11.65, z: 2.575 });
    close(ifcToViewer(ifc, C), { x: 0.15, y: -1.985, z: -8.1 });
  });

  it('kamera: yön birim, yukarı vektör dik ve Z’ye yakın; geri dönüşte konum korunur', () => {
    const cam = { position: { x: 10, y: 5, z: 10 }, target: { x: 0, y: 0, z: 0 } };
    const b = cameraToBcf(cam, C);
    expect(Math.hypot(b.direction.x, b.direction.y, b.direction.z)).toBeCloseTo(1, 9);
    expect(Math.hypot(b.up.x, b.up.y, b.up.z)).toBeCloseTo(1, 9);
    expect(b.direction.x * b.up.x + b.direction.y * b.up.y + b.direction.z * b.up.z).toBeCloseTo(
      0,
      9,
    );
    expect(b.up.z).toBeGreaterThan(0);
    const back = cameraFromBcf(b, C, b.distance);
    close(back.position, cam.position);
    close(back.target, cam.target);
    // Tepeden bakış: yukarı vektör Y
    const top = cameraToBcf({ position: { x: 0, y: 10, z: 0 }, target: { x: 0, y: 0, z: 0 } }, C);
    close(top.up, { x: 0, y: 1, z: 0 });
  });
});

describe('alan eşlemeleri', () => {
  it('yalnızca kapalı anlamındaki durumlar kapalı', () => {
    expect(bcfStatusToIssue('Closed')).toBe('closed');
    expect(bcfStatusToIssue('kapalı')).toBe('closed');
    expect(bcfStatusToIssue('In Progress')).toBe('open');
    expect(bcfStatusToIssue(undefined)).toBe('open');
  });
  it('öncelik adları', () => {
    expect(bcfPriorityToIssue('Normal')).toBe('medium');
    expect(bcfPriorityToIssue('YÜKSEK')).toBe('high');
    expect(bcfPriorityToIssue('Önemsiz')).toBeNull();
  });
});
