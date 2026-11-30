# ADR 0005 – API kimlik doğrulama ve kullanıcı kaydı

- Durum: Kabul edildi
- Tarih: 2026-11-30

## Karar

- **Varsayılan korumalı.** `registerAuth` her isteğe `onRequest` hook'u ekler; yalnızca
  `config: { public: true }` olan rotalar muaftır (şu an sadece `/health`). Bilinmeyen rotalar da
  401 döner. Yeni uç noktada kimlik doğrulamayı unutmak mümkün değildir.
- **Doğrulama:** `jose` ile Keycloak JWKS (`{issuer}/protocol/openid-connect/certs`, önbellekli);
  yalnızca RS256, `iss` = realm, `aud` = `cde-api`, süre (5 sn tolerans). ID token'lar (`aud`
  = `cde-web`) bu yüzden reddedilir. Token'lar loglanmaz.
- **Kullanıcı kaydı:** Keycloak'ta kullanıcı yönetimi yapılır; uygulama `users` tablosunda
  `keycloak_sub` ile eşleşen kaydı `GET /me` çağrısında oluşturur/günceller (ad, e-posta,
  `last_seen_at`). Proje üyelikleri ve roller Faz 1'de bu kayda bağlanacak.
- **Bağımlılık enjeksiyonu:** `buildApp(deps)` dış dünyayı (JWKS, sağlık kontrolleri, kullanıcı
  deposu) parametre alır. Birim testleri yerel anahtar ve sahte depolarla, entegrasyon testleri
  (`*.int.test.ts`) gerçek altyapı ve `createInfraDeps` ile çalışır.
- **/health:** DB, Redis ve her S3 bucket'ı paralel ve 2 sn zaman aşımıyla kontrol eder; biri
  başarısızsa `503 degraded`. Hangi bağımlılığın bozuk olduğunu gösterir; üretimde yalnızca iç
  ağdan erişilebilir olmalı (Faz 4).

## Notlar

- Prisma 7: `prisma-client` generator (ESM, `src/generated/prisma`, git'e girmez, `postinstall`
  ile üretilir) ve `@prisma/adapter-pg`. npm'deki `latest` etiketi bir 8.0 RC'yi gösterdiği için
  kararlı 7.10.1'e sabitlendi.
