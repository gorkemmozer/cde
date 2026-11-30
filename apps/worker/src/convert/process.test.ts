import { describe, expect, it, vi } from 'vitest';
import { processConvert, type ProcessDeps } from './process.js';

const VERSION = '0193a5b0-0000-7000-8000-0000000000c1';

function fakeDeps(
  convert: () => Promise<Uint8Array>,
  derivative: object | null = { version: { storageKey: 'src/model.ifc' } },
) {
  const updates: Record<string, unknown>[] = [];
  const store = {
    get: vi.fn(async () => new Uint8Array([1, 2, 3])),
    put: vi.fn(async () => undefined),
  };
  const db = {
    derivative: {
      findUnique: vi.fn(async () => derivative),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        updates.push(data);
        return {};
      }),
    },
  };
  const deps = {
    db,
    store,
    buckets: { files: 'files', derivatives: 'derivs' },
    converters: {
      fragments: { convert, fileName: 'model.frag', contentType: 'application/octet-stream' },
    },
  } as unknown as ProcessDeps;
  return { deps, updates, store };
}

describe('processConvert', () => {
  it('işleniyor → hazır; çıktı sürüme bağlı anahtara yazılır', async () => {
    const { deps, updates, store } = fakeDeps(async () => new Uint8Array([9, 9]));
    const r = await processConvert(
      deps,
      { versionId: VERSION, kind: 'fragments' },
      { finalAttempt: false },
    );
    expect(r).toMatchObject({ skipped: false, key: `derivatives/${VERSION}/model.frag`, bytes: 2 });
    expect(store.get).toHaveBeenCalledWith('files', 'src/model.ifc');
    expect(store.put).toHaveBeenCalledWith(
      'derivs',
      `derivatives/${VERSION}/model.frag`,
      new Uint8Array([9, 9]),
      'application/octet-stream',
    );
    expect(updates.map((u) => u.status)).toEqual(['processing', 'ready']);
    expect(updates[0]).toMatchObject({ attempts: { increment: 1 }, error: null });
  });

  it('son olmayan denemede hata: türev tekrar bekliyor, hata fırlatılır (BullMQ tekrar dener)', async () => {
    const { deps, updates } = fakeDeps(async () => {
      throw new Error('bozuk IFC');
    });
    await expect(
      processConvert(deps, { versionId: VERSION, kind: 'fragments' }, { finalAttempt: false }),
    ).rejects.toThrow('bozuk IFC');
    expect(updates.at(-1)).toEqual({ status: 'pending', error: 'bozuk IFC' });
  });

  it('son denemede hata: türev başarısız olarak işaretlenir', async () => {
    const { deps, updates } = fakeDeps(async () => {
      throw new Error('bozuk IFC');
    });
    await expect(
      processConvert(deps, { versionId: VERSION, kind: 'fragments' }, { finalAttempt: true }),
    ).rejects.toThrow();
    expect(updates.at(-1)).toEqual({ status: 'failed', error: 'bozuk IFC' });
  });

  it('türev kaydı yoksa (sürüm silinmiş) atlanır', async () => {
    const { deps, updates } = fakeDeps(async () => new Uint8Array(), null);
    expect(
      await processConvert(
        deps,
        { versionId: VERSION, kind: 'fragments' },
        { finalAttempt: false },
      ),
    ).toEqual({ skipped: true });
    expect(updates).toEqual([]);
  });

  it('dönüştürücüsü olmayan tür hata verir', async () => {
    const { deps } = fakeDeps(async () => new Uint8Array());
    await expect(
      processConvert(deps, { versionId: VERSION, kind: 'gltf' }, { finalAttempt: true }),
    ).rejects.toThrow(/dönüştürücü yok/);
  });
});
