# ADR 0012 – Pilot dağıtımı: üretim compose, internete açık TLS, yedek

- Durum: Kabul edildi (2026-12-01, dilim 1.8b; kullanıcı kararlarıyla)
- İlgili: ADR 0004 (geliştirme topolojisi), 1.8a güvenlik gözden geçirmesi bulgu 7
- Kılavuz: `docs/pilot-kurulum.md`

## Bağlam

Geliştirme yığını (`docker-compose.yml`) her servisi tüm arayüzlere açar, varsayılan parolalar
ve `start-dev` Keycloak kullanır; uygulamalar host'ta `pnpm dev` ile çalışır. Pilotta gerçek
veri ve dış firma kullanıcıları olacak.

## Kullanıcı kararları

1. **Erişim:** sunucu internete açık; sertifika **Let's Encrypt** (Caddy otomatik alır).
2. **E-posta:** şirket SMTP'si; Keycloak e-posta doğrulama ve parola sıfırlama açık.
3. **Yedek:** asgari yedek şimdi (tam çözüm Faz 4).
4. **CI:** üretim imajları her push'ta derlenir, prod yığınına karşı duman testi ve e2e çalışır.

## Karar

- **İmajlar** (`Dockerfile` hedefleri): `api`, `worker` (`pnpm deploy --prod` + tsup çıktısı,
  `node` kullanıcısı), `migrate` (Prisma CLI, tek seferlik), `web` (Caddy + derlenmiş web).
  Web yapılandırması **çalışma anında** `/config.js` ile verilir (Caddy ortam değişkenlerinden
  üretir); tek imaj her kurulumda çalışır.
- **`docker-compose.prod.yml`:** yalnızca Caddy port yayımlar (80/443). PostgreSQL'de Keycloak'a
  ayrı kullanıcı ve veritabanı; Redis parolalı; SeaweedFS ve Keycloak iç ağda. Keycloak `start`
  (üretim modu), TLS Caddy'de biter (`KC_PROXY_HEADERS=xforwarded`). Sırlar `.env.prod`'da,
  `scripts/prod-init.sh` rastgele üretir.
- **Üç ad:** `cde.<alan>` (web + `/api`), `auth.<alan>` (Keycloak), `dosya.<alan>` (S3).
  S3 ayrı ad olmak zorunda: imzalı URL yolu da imzalar, yol önekiyle vekillenemez. Ayrı origin
  yüklenen içeriği uygulamadan yalıtır; ayrıca dosya adında `CSP: sandbox`.
- **Keycloak yönetim konsolu** (`/admin`) yalnızca `ADMIN_ALLOW_CIDRS` ağlarından; kullanıcılar
  sunucudan `scripts/kc-user.sh` (kcadm) ile açılır. Üretim realm'i (`infra/prod/keycloak`) test
  kullanıcısı içermez; adres ve SMTP ortam değişkeninden; parola politikası (12+), kaba kuvvet
  koruması, `sslRequired: external`.
- **API:** üretimde geliştirme sırları, parolasız Redis ve `http` adresler reddedilir
  (`loadConfig`); `OIDC_JWKS_URL` iç adres (issuer genel adres kalır); `TRUST_PROXY`; kişi/IP başına
  hız sınırı (`@fastify/rate-limit`, 1200/dk). Kimlik doğrulama `preParsing` kancasında: rota
  düzeyindeki hız sınırından sonra çalışır, geçersiz token'lı istekler de sınıra sayılır.
- **Caddy güvenlik başlıkları:** HSTS, CSP (`script-src 'self' 'wasm-unsafe-eval'`, `connect-src`
  yalnızca auth/dosya adları, `frame-ancestors 'none'`), `nosniff`, `X-Frame-Options`,
  `Referrer-Policy`, `Server` başlığı yok.
- **Yedek:** `scripts/backup.sh` önce PostgreSQL dökümleri (cde, keycloak; okunabilirlik
  denetimi), sonra S3 aynası (artımlı). `scripts/restore.sh` geri yükler. Tatbikat yapıldı.
- **Test:** `CADDY_LOCAL_CERTS=local_certs` (iç CA) ve `infra/prod/docker-compose.test.yml`
  (Mailpit) ile aynı yığın CI'da kurulur: `scripts/prod-test-up.sh`, `scripts/prod-smoke.mjs`,
  e2e (`E2E_EXTERNAL=1`).

## Sonuçlar

- (+) Saldırı yüzeyi: dışarıda yalnızca 443 (ve ACME için 80); yönetim konsolu kapalı.
- (+) Üretim yığını her push'ta sıfırdan kurulup uçtan uca sınanır.
- (−) İmajlar büyük (api ~850 MB, worker ~930 MB, migrate ~2,6 GB); küçültme sonraya.
- (−) Tek sunucu, tek PostgreSQL: yüksek erişilebilirlik yok (Faz 4).
- (−) Yedek aynı veri merkezinde; uzak kopya ve şifreleme Faz 4.
- (−) `window.__cdeViewer` kancası üretim derlemesinde yok; ona dayanan 2 e2e testi prod yığınında
  atlanır.

## Ek (2026-12-07, dilim 2.12b)

- Caddy uç sunucudur: `trusted_proxies` yalnızca `TRUSTED_PROXIES` (varsayılan 127.0.0.1); istemcinin
  `X-Forwarded-For`'u yok sayılır. API `TRUST_PROXY` vekil sayısıdır (üretimde `1`), `true` üretimde
  reddedilir.
