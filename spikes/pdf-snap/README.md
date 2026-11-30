# Spike: PDF vektör snap ve ölçü doğruluğu

Sonuç ve karar: `docs/adr/0007-pdf-vektor-snap.md`. Workspace'e dahil değildir.

```bash
cd spikes/pdf-snap
pnpm install --ignore-workspace
node extract.mjs ../../samples/561-*.pdf    # çıkarma süresi, segment/nokta sayısı, snap sorgu hızı
node accuracy.mjs ../../samples/561-*.pdf   # ölçü yazıları ↔ tik arası mesafe, kalibrasyon
node noise.mjs ../../samples/561-*.pdf      # kesikli çizgi parçaları, eş doğrusal birleştirme
cp ../../samples/561-*.pdf public/pafta.pdf && npx vite --port 5181
node render.cjs                             # zoom seviyelerinde çizim süresi
node snapdemo.cjs                           # tarayıcıda indeks + snap işaretleri
```

`core.mjs`: ortamdan bağımsız çekirdek (operatör listesi → segmentler → Flatbush indeksleri, `snap`).
