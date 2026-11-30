# CDE – Yerel Ortak Veri Ortamı

[![CI](https://github.com/gorkemmozer/cde/actions/workflows/ci.yml/badge.svg)](https://github.com/gorkemmozer/cde/actions/workflows/ci.yml)

Files, Issues, RFI, Forms ve RVT/IFC/SKP/DWG/PDF görüntüleme; tamamen yerel sunucuda.

## Hızlı başlangıç

Gerekenler: Node 22, pnpm 10, Docker.

```bash
pnpm install
pnpm infra:up      # PostgreSQL, Redis, SeaweedFS, Keycloak, Caddy (sağlıklı olana kadar bekler)
pnpm infra:smoke   # altyapı yapılandırmasını doğrular
pnpm db:deploy     # veritabanı migration'ları
pnpm dev           # web, api, worker
```

Uçtan uca testler için bir kez `pnpm --filter @cde/web exec playwright install chromium`,
sonra `pnpm e2e`.

Uygulama: http://localhost:8080 — adresler ve test kullanıcıları için `CLAUDE.md`,
mimari kararlar için `docs/adr/`, plan için `docs/roadmap.md`.
