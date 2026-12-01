#!/usr/bin/env bash
# Pilot/üretim için .env.prod üretir: adresler + rastgele sırlar (dilim 1.8b).
#   scripts/prod-init.sh <alan-adı> <yönetici-e-postası> [çıktı-dosyası]
#   ör. scripts/prod-init.sh cde.firma.com.tr it@firma.com.tr
# Adlar: cde.<alan> yerine verilen ad uygulama; auth.<ana alan> ve dosya.<ana alan> türetilir.
# Var olan dosyanın üzerine yazmaz (sırlar değişirse veriye erişim kaybolur).
set -euo pipefail

app_host=${1:?"kullanım: $0 <uygulama-adı, ör. cde.firma.com.tr> <acme-e-postası> [dosya]"}
acme_email=${2:?"Let's Encrypt bildirim e-postası gerekli"}
out=${3:-.env.prod}
base=${app_host#*.}

if [[ -e $out ]]; then
  echo "$out zaten var; sırların üzerine yazılmaz. Silip yeniden çalıştırın veya elle düzenleyin." >&2
  exit 1
fi

# Onaltılık: URL ve kabuk kaçışı gerektirmez (bayt sayısı × 2 karakter)
secret() { openssl rand -hex "${1:-24}"; }

umask 077
cat > "$out" <<ENV
# Üretim yapılandırması – $(date -u +%Y-%m-%dT%H:%MZ) tarihinde scripts/prod-init.sh üretti.
# GİZLİDİR: git'e girmez, yedeği ayrı ve güvenli yerde saklanır.

# Adresler (DNS A/AAAA kayıtları bu sunucuyu göstermeli; 80 ve 443 internete açık)
APP_HOST=$app_host
AUTH_HOST=auth.$base
FILES_HOST=dosya.$base
ACME_EMAIL=$acme_email
# Keycloak yönetim konsoluna (/admin) erişebilecek ağlar (boşlukla ayrılmış CIDR)
ADMIN_ALLOW_CIDRS=private_ranges

# Sırlar (rastgele üretildi)
POSTGRES_PASSWORD=$(secret)
KEYCLOAK_DB_PASSWORD=$(secret)
REDIS_PASSWORD=$(secret)
S3_ACCESS_KEY=cde$(secret 8)
S3_SECRET_KEY=$(secret)
KEYCLOAK_ADMIN=admin
KEYCLOAK_ADMIN_PASSWORD=$(secret 16)

# Şirket SMTP'si (Keycloak: e-posta doğrulama, parola sıfırlama) – DOLDURUN
SMTP_HOST=
SMTP_PORT=587
SMTP_FROM=cde@$base
SMTP_USER=
SMTP_PASSWORD=
SMTP_STARTTLS=true
SMTP_SSL=false

# Yedekleme (scripts/backup.sh)
BACKUP_DIR=/srv/cde-yedek
BACKUP_KEEP_DAYS=14

# İsteğe bağlı
RATE_LIMIT_PER_MINUTE=1200
WORKER_CONCURRENCY=1
ENV
echo "$out yazıldı. SMTP_* alanlarını doldurun; KEYCLOAK_ADMIN_PASSWORD ilk giriş için:"
grep '^KEYCLOAK_ADMIN_PASSWORD=' "$out"
