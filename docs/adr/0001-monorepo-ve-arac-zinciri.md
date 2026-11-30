# ADR 0001 – Monorepo ve araç zinciri

- Durum: Kabul edildi
- Tarih: 2026-11-30

## Bağlam

Web, API ve worker aynı tipleri (Zod şemaları, roller, kuyruk adları) paylaşıyor.
Kod Claude Code ile, küçük dilimler halinde yazılacak; hızlı ve tutarlı geri bildirim döngüsü gerekli.

## Karar

- pnpm workspaces + Turborepo; görevler: `dev`, `build`, `lint`, `typecheck`, `test`.
- Workspace paketleri (`@cde/shared`) derlenmez, TS kaynağı olarak dışa açılır.
  Vite ve tsx bunu doğrudan çözer; api/worker üretim build'i tsup ile paketleri gömer.
- Tek kök ESLint flat config (typescript-eslint strict), Prettier, Vitest (paket başına).
- Bağımlılıklar tam sürümle sabitlenir; yükseltmeler bilinçli yapılır.
- `samples/` git'e girmez; büyük IFC/RVT dosyaları depo boyutunu şişirmesin.

## Sonuçlar

- Paylaşılan kodda değişiklik anında tüm uygulamalara yansır, ayrı build adımı yok.
- `@cde/shared` npm'e yayınlanacak bir paket değildir; böyle bir ihtiyaç doğarsa build eklenir.
