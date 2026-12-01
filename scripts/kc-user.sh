#!/usr/bin/env bash
# Üretim Keycloak'unda kullanıcı açar (dilim 1.8b). Yönetim konsolu internete kapalı olduğu için
# konteyner içinden kcadm ile çalışır. E-posta doğrulanmış açılır (kişiyi yönetici tanıyor).
#   scripts/kc-user.sh <kullanıcı-adı> <e-posta> <ad> <soyad> [--project-creator] [--password P]
# --password verilmezse geçici parola üretilir; kişi ilk girişte değiştirir.
# Ortam: ENV_FILE (varsayılan .env.prod), COMPOSE_FILES (varsayılan docker-compose.prod.yml)
set -euo pipefail
cd "$(dirname "$0")/.."
username=${1:?"kullanım: $0 <kullanıcı-adı> <e-posta> <ad> <soyad> [--project-creator] [--password P]"}
email=${2:?}; first=${3:?}; last=${4:?}; shift 4
creator=false; password=''; temporary=true
while (($#)); do
  case $1 in
    --project-creator) creator=true ;;
    --password) password=${2:?}; temporary=false; shift ;;
    *) echo "bilinmeyen seçenek: $1" >&2; exit 1 ;;
  esac
  shift
done
[[ -n $password ]] || password=$(openssl rand -hex 8)-Gc1!

compose=(docker compose)
for f in ${COMPOSE_FILES:-docker-compose.prod.yml}; do compose+=(-f "$f"); done
compose+=(--env-file "${ENV_FILE:-.env.prod}")

"${compose[@]}" exec -T -e U="$username" -e E="$email" -e F="$first" -e L="$last" \
  -e P="$password" -e T="$temporary" -e C="$creator" keycloak bash -s <<'KC'
set -euo pipefail
kc=/opt/keycloak/bin/kcadm.sh
$kc config credentials --server http://localhost:8080 --realm master \
  --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD" 2>/dev/null
id=$($kc create users -r cde -s username="$U" -s email="$E" -s firstName="$F" -s lastName="$L" \
  -s enabled=true -s emailVerified=true -i)
# Parola politikaya takılırsa (ya da rol atanamazsa) yarım kullanıcı bırakılmaz
trap '$kc delete "users/$id" -r cde; echo "kullanıcı açılamadı, geri alındı: $U" >&2' ERR
$kc set-password -r cde --userid "$id" --new-password "$P" $([[ $T == true ]] && echo --temporary)
if [[ $C == true ]]; then $kc add-roles -r cde --uid "$id" --rolename project-creator; fi
trap - ERR
echo "kullanıcı açıldı: $U"
KC
[[ $temporary == true ]] && echo "geçici parola (ilk girişte değişir): $password"
exit 0
