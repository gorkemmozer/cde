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

- [x] **Spike: That Open Engine sürüm seçimi** → ADR 0006 (3.6.x sabit). Takip:
  - [ ] 100 MB+ gerçek IFC ile dönüştürme süresi/bellek (hedef: 200 MB < 5 dk)
  - [ ] Geliştirme makinesinde (gerçek GPU) FPS ölçümü – `spikes/thatopen`
  - [ ] Aykırı elemanları dışlayan kamera sığdırma; ölçü etiketi görünürlüğü
- [x] **Spike: PDF vektör snap** → ADR 0007 (pdf.js 6.5 + Flatbush, tarayıcıda). Kalibrasyonla
      461/461 ölçü ±%0,5 içinde. Takip:
  - [ ] Kesişim snap'i, eş doğrusal birleştirme ve snap önceliği (viewer2d)
  - [ ] Farklı kaynaklardan PDF örnekleri (Revit, AutoCAD plot, taranmış) ile aynı testler

### Faz 1 kod dilimleri

- [x] 1.1a Veri modeli (Project, Member, Folder, FolderGrant, Document, Version, Derivative,
      AuditLog), yetki fonksiyonları, proje/üye/klasör API'leri (ADR 0008)
- [x] 1.1b Web: proje listesi ve oluşturma, klasör gezgini, üye yönetimi, proje arşivleme + e2e
- [ ] Klasör yetkisi yönetimi API/UI; klasör yeniden adlandırma/silme

## Faz 2 – DWG ve SKP dönüştürme, markup, Issues (Hafta 11–18)

- Faz öncesi: ODA File Converter ve SketchUp SDK lisans şartlarının kontrolü.

## Faz 3 – Revit ve RFI (Hafta 19–26)

## Faz 4 – Forms, mobil, raporlar, canlıya alma (Hafta 27–34)
