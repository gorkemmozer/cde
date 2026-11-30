# ADR 0004 – Geliştirme ortamı topolojisi

- Durum: Kabul edildi
- Tarih: 2026-11-30

## Karar

- Altyapı (PostgreSQL, Redis, SeaweedFS, Keycloak, Caddy) Docker Compose'da; uygulamalar
  (web, api, worker) host'ta `pnpm dev` ile çalışır. Hızlı yeniden yükleme ve kolay hata ayıklama için.
- `docker-compose.yml` her değişkene varsayılan verir; `.env` olmadan da çalışır.
- Keycloak tarayıcıya doğrudan `http://localhost:8180` adresinden açılır (`KC_HOSTNAME` sabit),
  böylece token `iss` değeri tarayıcı ve API için aynıdır. Keycloak verisi PostgreSQL'de ayrı
  `keycloak` veritabanındadır; realm `infra/keycloak/cde-realm.json`'dan ilk açılışta içe aktarılır
  (mevcut realm üzerine yazılmaz → realm değişikliği için `pnpm infra:reset`).
- Caddy `http://localhost:8080`'de tek origin sunar: `/api/*` → api:3000, geri kalan → web:5173.
  Vite ve API bu yüzden `0.0.0.0`'da dinler.
- Geliştirmede düz HTTP; HTTPS ve Keycloak'ın da Caddy arkasına alınması Faz 4 (canlıya alma).

## Kimlik ayrıntıları

- `cde-web`: public client, yalnızca Authorization Code + PKCE (S256); direct grant kapalı.
- Access token `aud` değeri `cde-api` (audience mapper); API bunu doğrular.
- Keycloak rolleri kullanılmaz; proje rolleri (admin/editor/viewer) uygulama veritabanındadır.
- Test kullanıcıları (yalnızca geliştirme): `admin`, `editor`, `viewer` — parola `Test1234!`.
