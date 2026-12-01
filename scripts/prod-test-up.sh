#!/usr/bin/env bash
# Üretim yığınını TEST için ayağa kaldırır (dilim 1.8b; CI'daki `production` işi de bunu çalıştırır):
# iç CA'lı sertifika, sahte SMTP (Mailpit), test kullanıcıları. Gerçek kurulumda KULLANILMAZ.
#   scripts/prod-test-up.sh [env-dosyası]      (varsayılan .env.prod.test; yoksa üretilir)
# Önkoşul: /etc/hosts'ta "127.0.0.1 cde.ornek.test auth.ornek.test dosya.ornek.test".
# SKIP_BUILD=1: imajlar önceden derlendiyse yeniden derlenmez.
set -euo pipefail
cd "$(dirname "$0")/.."
env_file=${1:-.env.prod.test}
export ENV_FILE=$env_file COMPOSE_FILES="docker-compose.prod.yml infra/prod/docker-compose.test.yml"
compose=(docker compose -f docker-compose.prod.yml -f infra/prod/docker-compose.test.yml
  --env-file "$env_file")

if [[ ! -e $env_file ]]; then
  scripts/prod-init.sh cde.ornek.test ci@ornek.test "$env_file" > /dev/null
  sed -i 's/^SMTP_HOST=$/SMTP_HOST=mailpit/; s/^SMTP_PORT=.*/SMTP_PORT=1025/;
    s/^SMTP_STARTTLS=.*/SMTP_STARTTLS=false/; s#^ADMIN_ALLOW_CIDRS=.*#ADMIN_ALLOW_CIDRS=203.0.113.0/24#' \
    "$env_file"
  echo "CADDY_LOCAL_CERTS=local_certs" >> "$env_file"
fi

"${compose[@]}" up -d --wait --wait-timeout 600 $([[ ${SKIP_BUILD:-} == 1 ]] || echo --build)
"${compose[@]}" cp caddy:/data/caddy/pki/authorities/local/root.crt .caddy-test-root.crt
NODE_EXTRA_CA_CERTS=.caddy-test-root.crt node scripts/prod-smoke.mjs "$env_file"

# e2e kullanıcıları (üretim parola politikası: en az 12 karakter)
for u in "admin admin@cde.local Ayşe Yönetici --project-creator" \
  "editor editor@cde.local Mehmet Düzenleyici" "viewer viewer@cde.local Zeynep Görüntüleyici"; do
  # shellcheck disable=SC2086
  scripts/kc-user.sh $u --password "${E2E_PASSWORD:-Test1234!Uzun}" 2>&1 | grep -v 'exists' || true
done
