#!/usr/bin/env bash
# Yedekten geri yükleme (dilim 1.8b). VERİTABANLARININ ÜZERİNE YAZAR.
#   scripts/restore.sh <yedek-klasörü, ör. /srv/cde-yedek/20261201-020000> [env-dosyası]
# Uygulama, worker, Keycloak ve Caddy durdurulur; PostgreSQL ve SeaweedFS çalışır kalır.
# S3 aynası ($BACKUP_DIR/s3) geri yazılır; ardından yığın yeniden başlatılır.
set -euo pipefail
cd "$(dirname "$0")/.."
src=${1:?"kullanım: $0 <yedek-klasörü> [env-dosyası]"}
env_file=${2:-.env.prod}
set -a; source "$env_file"; set +a
compose=(docker compose -f docker-compose.prod.yml --env-file "$env_file")
s3_dir="$(dirname "$src")/s3"
for f in "$src/cde.dump" "$src/keycloak.dump" "$s3_dir/cde-files"; do
  [[ -e $f ]] || { echo "eksik: $f" >&2; exit 1; }
done
if [[ ${RESTORE_YES:-} != evet ]]; then
  read -r -p "Veritabanlarının üzerine yazılacak ($src). Devam için 'evet': " answer
  [[ $answer == evet ]] || exit 1
fi
log() { echo "[geri yükleme $(date -u +%H:%M:%S)] $*"; }

log "uygulama durduruluyor"
"${compose[@]}" stop caddy api worker keycloak
"${compose[@]}" up -d --wait postgres seaweedfs

log "veritabanları"
"${compose[@]}" exec -T postgres pg_restore -U cde -d cde --clean --if-exists --no-owner \
  < "$src/cde.dump"
"${compose[@]}" exec -T postgres pg_restore -U keycloak -d keycloak --clean --if-exists \
  --no-owner < "$src/keycloak.dump"

log "S3"
"${compose[@]}" run --rm -T s3-init > /dev/null
for bucket in cde-files cde-derivatives; do
  [[ -d $s3_dir/$bucket ]] || continue
  "${compose[@]}" run --rm --no-deps -T -v "$s3_dir:/backup:ro" --entrypoint aws s3-init \
    --endpoint-url http://seaweedfs:8333 --only-show-errors s3 sync "/backup/$bucket" "s3://$bucket"
done

log "yığın başlatılıyor"
"${compose[@]}" up -d --wait
log "tamam"
