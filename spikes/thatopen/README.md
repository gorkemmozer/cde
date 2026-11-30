# Spike: That Open Engine (IFC → Fragments, görüntüleme, ölçü)

Sonuç ve karar: `docs/adr/0006-ifc-goruntuleme-thatopen.md`. Bu klasör workspace'in parçası
değildir; ana koda girmez, yalnızca referans ve tekrar ölçüm içindir.

```bash
cd spikes/thatopen
pnpm install --ignore-workspace
node convert.mjs ../../samples/*.ifc     # out/*.frag + süre/bellek
npx vite                                 # http://localhost:5180 – konsolda window.spike API'si
node run.cjs AUM-Steel-R00               # başsız ölçüm: yükleme, seçim, snap, FPS
node measure.cjs                         # fare ile uzunluk ölçüsü + kesit düzlemi
```

Tarayıcı konsolunda: `await spike.load('AUM-Steel-R00')`, `await spike.fps()`,
`await spike.pick(x, y)`, `await spike.dims(localId)`.
