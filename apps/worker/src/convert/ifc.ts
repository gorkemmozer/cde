import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import * as FRAGS from '@thatopen/fragments';

// web-ifc'nin .wasm dosyaları paketin kök dizininde (bkz. docs/adr/0006)
const webIfcDir = dirname(createRequire(import.meta.url).resolve('web-ifc'));

/** IFC baytlarını That Open Fragments'e çevirir. Çıktı bayt düzeyinde deterministik değildir. */
export async function ifcToFragments(
  ifc: Uint8Array,
  onProgress?: (p: number) => void,
): Promise<Uint8Array> {
  const importer = new FRAGS.IfcImporter();
  importer.wasm = { path: `${webIfcDir}/`, absolute: true };
  return importer.process({ bytes: ifc, ...(onProgress ? { progressCallback: onProgress } : {}) });
}
