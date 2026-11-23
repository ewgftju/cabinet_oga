#!/bin/sh
set -eu

: "${BACKUP_DB_HOST:?Set BACKUP_DB_HOST}"
: "${BACKUP_DB_PASSWORD:?Set BACKUP_DB_PASSWORD}"
: "${MINIO_ENDPOINT_URL:?Set MINIO_ENDPOINT_URL}"
: "${MINIO_ACCESS_KEY:?Set MINIO_ACCESS_KEY}"
: "${MINIO_SECRET_KEY:?Set MINIO_SECRET_KEY}"

BACKUP_DB_PORT="${BACKUP_DB_PORT:-5432}"
BACKUP_DB_USER="${BACKUP_DB_USER:-saq_oga_backup}"
SAQ_DB_NAME="${SAQ_DB_NAME:-saq_cabinet_oga}"
MINIO_BUCKET="${MINIO_BUCKET:-saq-oga}"
BACKUP_INTERVAL_SECONDS="${BACKUP_INTERVAL_SECONDS:-86400}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"

if [ ! -f /backups/.saq-storage-ready ]; then
    echo "Missing /backups/.saq-storage-ready; refusing to use an unverified backup mount" >&2
    exit 1
fi

mkdir -p /backups/sets
export PGPASSWORD="$BACKUP_DB_PASSWORD"

cleanup_partial() {
    rm -rf "${staging:-}"
}

trap cleanup_partial EXIT INT TERM

run_backup() {
    timestamp="$(date -u +%Y-%m-%dT%H-%M-%SZ)"
    target="/backups/sets/${timestamp}"
    staging="/backups/sets/.${timestamp}.tmp"
    saq_tmp="${staging}/${SAQ_DB_NAME}.dump"
    minio_tmp="${staging}/minio"

    rm -rf "$staging"
    mkdir -p "$minio_tmp"

    pg_dump --host "$BACKUP_DB_HOST" --port "$BACKUP_DB_PORT" --username "$BACKUP_DB_USER" \
        --dbname "$SAQ_DB_NAME" --format custom --no-owner --no-acl --file "$saq_tmp"

    mc alias set source "$MINIO_ENDPOINT_URL" "$MINIO_ACCESS_KEY" "$MINIO_SECRET_KEY" >/dev/null
    mc mirror --overwrite "source/$MINIO_BUCKET" "$minio_tmp"

    (cd "$staging" && sha256sum "${SAQ_DB_NAME}.dump" > SHA256SUMS)
    printf 'created_at=%s\nsaq_database=%s\nminio_bucket=%s\n' \
        "$timestamp" "$SAQ_DB_NAME" "$MINIO_BUCKET" > "$staging/MANIFEST"
    mv "$staging" "$target"

    find /backups/sets -mindepth 1 -maxdepth 1 -type d ! -name '.*.tmp' \
        -mtime "+$BACKUP_RETENTION_DAYS" -exec rm -rf {} +
    find /backups/sets -mindepth 1 -maxdepth 1 -type d -name '.*.tmp' -mtime +1 -exec rm -rf {} +
    date +%s > /backups/.last-success.tmp
    mv /backups/.last-success.tmp /backups/.last-success
    printf 'Backup completed: %s\n' "$timestamp"
}

if [ "${BACKUP_RUN_ONCE:-false}" = "true" ]; then
    run_backup
    exit 0
fi

while true; do
    run_backup
    sleep "$BACKUP_INTERVAL_SECONDS" &
    wait $!
done