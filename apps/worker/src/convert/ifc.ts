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

/**
 * Fragments çıktısının yan bilgisi (dilim 2.7): modelin koordinatları. Görüntüleyici noktasını IFC
 * dünya koordinatına çevirmek için (`viewerToIfc`, BCF). Çıktıyı tek iş parçacıklı modelle açar.
 */
export async function fragmentsMeta(fragments: Uint8Array): Promise<{ coordinates: number[] }> {
  const model = new FRAGS.SingleThreadedFragmentsModel('meta', fragments);
  try {
    await model.ready;
    return { coordinates: model.getCoordinates() };
  } finally {
    model.dispose();
  }
}
