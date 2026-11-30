# CDE – Yerel Ortak Veri Ortamı

ACC alternatifi: Files, Issues, RFI, Forms ve RVT/IFC/SKP/DWG/PDF görüntüleme + ölçü.
Tamamen yerel sunucuda çalışır; dış bulut servisine bağımlılık eklenmez.

## Yığın

- pnpm + Turborepo monorepo, TypeScript strict (TS 6.0'a sabit, bkz. docs/adr/0002)
- web (`apps/web`): React 19, Vite, Mantine, TanStack Query
- api (`apps/api`): Fastify 5, Zod 4 (fastify-type-provider-zod), Prisma, PostgreSQL
- worker (`apps/worker`): BullMQ (Redis); dosyalar MinIO'da
- ortak (`packages/shared`): Zod şemaları, roller, yetki fonksiyonları
- kimlik: Keycloak OIDC

## Komutlar

- `pnpm dev` – tüm uygulamalar
- `pnpm test` – Vitest
- `pnpm e2e` – Playwright
- `pnpm lint && pnpm typecheck` – her commit öncesi
- `pnpm format` – Prettier
- `docker compose up -d` – altyapı

## Kurallar

- Her API uç noktası Zod şeması + yetki kontrolü + test ile gelir
- Şemalar API ve web arasında paylaşılıyorsa `packages/shared` içinde tanımlanır
- Yetki kontrolü her zaman proje üyeliği üzerinden (`packages/shared/permissions`)
- Dosyalar API üzerinden değil, MinIO presigned URL ile yüklenir
- Dönüştürme işleri idempotent olmalı; aynı sürüm iki kez işlenebilir
- Arayüz metinleri Türkçe, kod ve commit mesajları İngilizce
- Veritabanı değişikliği = Prisma migration; elle SQL yok
- Önemli kararlar `docs/adr/` altına kısa ADR olarak yazılır
- Bağımlılık sürümleri tam sürüm olarak sabitlenir (`^` yok)
- Workspace paketleri derlenmez, TS kaynağı olarak dışa açılır (`exports: ./src/index.ts`);
  api/worker build'i bunları tsup ile çıktıya gömer
- Örnek dosyalar `samples/` altında durur ama git'e girmez

## Alan sözlüğü

- Project > Folder > Document > Version (her yükleme yeni Version)
- Derivative: bir Version'ın dönüştürülmüş web çıktısı
- Issue / RFI: bir Version'a ve isteğe bağlı konuma (pin) bağlı kayıt

## Yol haritası

Fazlar ve açık denemeler (spike) için: `docs/roadmap.md`
