# Yol haritası

Ayrıntılı plan: "Yerel CDE Projesi – Claude Code Yol Haritası" dokümanı. Burada yalnızca
güncel durum ve dokümana sonradan eklenen maddeler tutulur.

## Faz 0 – Hazırlık ve iskelet (Hafta 1–2) ✅

- [x] 0.1 Monorepo iskeleti, CLAUDE.md, lint/typecheck/test komutları
- [x] 0.2 docker-compose: PostgreSQL, Redis, SeaweedFS (MinIO yerine, ADR 0003), Keycloak (realm import + test kullanıcıları), Caddy
- [x] 0.3 API: sağlık uç noktası (DB/Redis/S3), Prisma bağlantısı, Keycloak JWT doğrulama, `/me` (ADR 0005)
- [x] 0.4 Web: oidc-client-ts ile giriş/çıkış, korumalı rota, boş proje listesi; Playwright testi
- [x] 0.5 CI (GitHub Actions): lint, typecheck, test, build, `infra:smoke`, `db:deploy`, `db:check`, `test:int`, e2e

## Faz 1 – Files + PDF/IFC görüntüleme ve ölçü (Hafta 3–10)

Faz başında, kodlamadan önce iki deneme (spike) yapılır; sonuçları ADR olarak yazılır.

- [ ] **Spike: That Open Engine sürüm seçimi (1–2 gün).** `@thatopen/components` ve
      `@thatopen/fragments` büyük sürümler arasında API değiştirdi (Fragments v3'te IFC import ve
      yükleme farklı). Node worker'da IFC → Fragments dönüşümü + tarayıcıda yükleme + ölçü aracını
      samples/ifc'deki en büyük dosyayla dene; sürümü sabitle → ADR.
- [ ] **Spike: PDF vektör snap (2–3 gün).** PDF.js çizgileri doğrudan vermez; `getOperatorList`
      ile yol operatörlerini ve dönüşüm matrislerini çözüp snap noktası üretmeyi büyük bir paftada
      dene. Ölç: çıkarma süresi, bellek, snap doğruluğu. Yetersizse alternatif (sunucuda ön işleme)
      → ADR.

## Faz 2 – DWG ve SKP dönüştürme, markup, Issues (Hafta 11–18)

- Faz öncesi: ODA File Converter ve SketchUp SDK lisans şartlarının kontrolü.

## Faz 3 – Revit ve RFI (Hafta 19–26)

## Faz 4 – Forms, mobil, raporlar, canlıya alma (Hafta 27–34)
