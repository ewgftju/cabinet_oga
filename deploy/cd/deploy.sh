#!/usr/bin/env bash
# Выкатка Кабинета ОГА (APP_DIR, по умолчанию /srv/saq-oga) на указанный коммит.
#
# Обычно запускается из deploy/cd/poll.sh (cron), когда в ветке production появляется новый коммит
# (туда его переносит GitHub Actions после зелёного CI). Вручную:
#   git -C /srv/saq-oga fetch origin production
#   git -C /srv/saq-oga show origin/production:deploy/cd/deploy.sh > /tmp/saq-oga-deploy.sh
#   flock /tmp/saq-oga-deploy.lock bash /tmp/saq-oga-deploy.sh origin/production
# Скрипт запускается из копии во /tmp: git reset ниже переписывает сам deploy/cd/deploy.sh.
#
# Шаги: код -> сборка образов -> тесты бэкенда в новом образе на PostgreSQL стенда (отдельная база) ->
# бэкап БД -> перезапуск backend, frontend и воркеров -> проверка здоровья. Сбой любого шага возвращает
# прежние код и образы; если контейнеры уже перезапущены — поднимает прежние. Миграции не откатываются:
# для этого бэкап.
set -Eeuo pipefail

APP_DIR="${APP_DIR:-/srv/saq-oga}"
BACKUP_DIR="${BACKUP_DIR:-/srv/backups/saq-oga-deploy}"
KEEP_BACKUPS="${KEEP_BACKUPS:-14}"
TARGET="${1:-origin/production}"

cd "$APP_DIR"
env_value() { sed -n "s/^$1=//p" deploy/.env | tail -n 1; }
PROJECT="$(env_value COMPOSE_PROJECT_NAME)"
PROJECT="${PROJECT:-saq-oga}"
FRONTEND_PORT="$(env_value FRONTEND_HTTP_PORT)"
COMPOSE=(docker compose --env-file deploy/.env -f docker-compose.yml)
SERVICES=(backend frontend)
# Воркеры — из образа backend, перезапускаются вместе с ним (с профилем — только включённые)
workers() { "${COMPOSE[@]}" config --services | grep -- '-worker$' || true; }

log() { echo "==> $(date -Is) $*"; }

retag() {  # retag <откуда> <куда> для всех SERVICES, если исходный образ есть
  for service in "${SERVICES[@]}"; do
    if docker image inspect "$PROJECT-$service:$1" >/dev/null 2>&1; then
      docker tag "$PROJECT-$service:$1" "$PROJECT-$service:$2"
    fi
  done
}

prev_rev="$(git rev-parse HEAD)"
new_rev="$(git rev-parse "$TARGET")"
step="prepare"
restarted=0
backup=""

on_error() {
  local code=$?
  trap - ERR
  set +e
  echo "!! $(date -Is) шаг \"$step\" не прошёл (код $code), откат на ${prev_rev:0:8}" >&2
  [ "$restarted" = 1 ] && "${COMPOSE[@]}" logs --tail 80 backend >&2
  [ "$step" = "database backup" ] && [ -n "$backup" ] && rm -f -- "$backup"
  retag rollback latest
  git reset --quiet --hard "$prev_rev"
  if [ "$restarted" = 1 ]; then
    "${COMPOSE[@]}" up -d --no-deps "${SERVICES[@]}" $(workers)
    echo "!! подняты прежние образы; миграции новой версии могли примениться — бэкап $backup" >&2
  else
    echo "!! контейнеры не перезапускались, работает прежняя версия" >&2
  fi
  exit 1
}

log "deploy ${prev_rev:0:8} -> ${new_rev:0:8}: $(git log --format=%s -1 "$new_rev")"
# Сначала запоминаем работающие образы, только потом включаем откат на них
retag latest rollback
trap on_error ERR

step="checkout"
# Неотслеживаемые файлы сервера (deploy/.env, справочник) git reset не трогает
git reset --quiet --hard "$new_rev"

step="build"
log "build ${SERVICES[*]}"
"${COMPOSE[@]}" build "${SERVICES[@]}"

# Тесты — в отдельной базе oga_ci (pytest создаёт test_oga_ci) под суперпользователем postgres;
# рабочая база не затрагивается. Пакеты для тестов ставятся только в одноразовый контейнер.
step="backend tests"
log "backend tests"
docker run --rm --network "${PROJECT}_default" --memory 900m \
  -e PGU="$(env_value POSTGRES_USER)" -e PGP="$(env_value POSTGRES_PASSWORD)" \
  -e DJANGO_SETTINGS_MODULE=config.settings.test \
  --entrypoint sh "$PROJECT-backend:latest" -c '
    set -e
    export OGA_TEST_DATABASE_URL="$(python -c "import os, urllib.parse as u; print(\"postgres://%s:%s@postgres:5432/oga_ci\" % (u.quote(os.environ[\"PGU\"], safe=\"\"), u.quote(os.environ[\"PGP\"], safe=\"\")))")"
    pip install --quiet --no-cache-dir --root-user-action=ignore pytest==8.4.2 pytest-django==4.11.1
    python -m pytest -q -p no:cacheprovider --create-db
  '

step="database backup"
log "database backup"
mkdir -p "$BACKUP_DIR"
backup="$BACKUP_DIR/$(env_value SAQ_DB_NAME)-$(date +%Y%m%d-%H%M%S)-${new_rev:0:8}.dump"
docker exec "$PROJECT-postgres-1" pg_dump -U "$(env_value POSTGRES_USER)" -Fc "$(env_value SAQ_DB_NAME)" > "$backup"
ls -1t "$BACKUP_DIR"/*.dump | tail -n +"$((KEEP_BACKUPS + 1))" | xargs -r rm -f --
log "backup $backup"

healthy() {
  local status code
  for _ in $(seq 1 60); do
    status="$(docker inspect -f '{{.State.Health.Status}}' "$PROJECT-backend-1" 2>/dev/null || true)"
    code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${FRONTEND_PORT:-8090}/healthz" || true)"
    [ "$status" = healthy ] && [ "$code" = 200 ] && return 0
    sleep 5
  done
  return 1
}

step="restart"
# БД и хранилище пересоздаются, только если изменилась их конфигурация
"${COMPOSE[@]}" up -d --no-deps postgres minio
restart=("${SERVICES[@]}" $(workers))
log "restart ${restart[*]}"
restarted=1
"${COMPOSE[@]}" up -d --no-deps "${restart[@]}"

step="health check"
healthy

trap - ERR
docker image prune -f >/dev/null || true
log "OK ${new_rev:0:8}"
