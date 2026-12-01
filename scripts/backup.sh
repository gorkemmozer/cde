#!/usr/bin/env bash
# Asgari yedek (dilim 1.8b; tam çözüm Faz 4). Sunucuda depo kökünden, cron/systemd ile gecelik:
#   scripts/backup.sh [env-dosyası]        (varsayılan .env.prod)
# - PostgreSQL: cde ve keycloak veritabanları, pg_dump özel biçim → $BACKUP_DIR/<zaman>/
# - S3: cde-files ve cde-derivatives → $BACKUP_DIR/s3/ (nesneler değişmez; artımlı aynalama)
# Sıra önemli: önce veritabanı, sonra S3 — S3 kopyası dökümdeki her sürümün nesnesini içerir.
# BACKUP_DIR ayrı bir diskte olmalı. .env.prod (sırlar) bu yedeğe girmez; ayrıca saklanır.
set -euo pipefail
cd "$(dirname "$0")/.."
env_file=${1:-.env.prod}
set -a; source "$env_file"; set +a
: "${BACKUP_DIR:?}" "${BACKUP_KEEP_DAYS:=14}"
compose=(docker compose -f docker-compose.prod.yml --env-file "$env_file")

stamp=$(date -u +%Y%m%d-%H%M%S)
dir="$BACKUP_DIR/$stamp"
mkdir -p "$dir" "$BACKUP_DIR/s3"
log() { echo "[yedek $(date -u +%H:%M:%S)] $*"; }

log "veritabanları → $dir"
"${compose[@]}" exec -T postgres pg_dump -U cde -Fc cde > "$dir/cde.dump"
"${compose[@]}" exec -T postgres pg_dump -U keycloak -Fc keycloak > "$dir/keycloak.dump"
# Döküm okunabilir mi (bozuk/boş döküm sessizce yedek sayılmasın)
for db in cde keycloak; do
  "${compose[@]}" exec -T postgres pg_restore --list < "$dir/$db.dump" > /dev/null
done

log "S3 → $BACKUP_DIR/s3"
for bucket in cde-files cde-derivatives; do
  "${compose[@]}" run --rm --no-deps -T -v "$BACKUP_DIR/s3:/backup" --entrypoint aws s3-init \
    --endpoint-url http://seaweedfs:8333 --only-show-errors s3 sync "s3://$bucket" "/backup/$bucket"
done

{
  echo "zaman=$stamp"
  echo "surumler=$("${compose[@]}" exec -T postgres psql -U cde -d cde -tAc 'SELECT count(*) FROM versions')"
  du -sh "$dir"/*.dump "$BACKUP_DIR/s3"/* | sed 's/^/boyut /'
} > "$dir/manifest.txt"

log "eski yedekler siliniyor (> $BACKUP_KEEP_DAYS gün)"
find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20*' -mtime +"$BACKUP_KEEP_DAYS" \
  -exec rm -rf {} +
log "tamam: $dir"
