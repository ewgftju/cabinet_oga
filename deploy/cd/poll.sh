#!/usr/bin/env bash
# Опрос ветки production. Cron пользователя развёртывания на сервере:
#   */2 * * * * flock -n /tmp/saq-oga-deploy.lock bash /srv/saq-oga/deploy/cd/poll.sh >> /srv/saq-oga/deploy.log 2>&1
# Новый коммит выкатывается deploy.sh из этого же коммита. Коммит, на котором выкатка упала,
# повторно не пробуется (.deploy-failed) — до следующего коммита или ручного запуска.
set -uo pipefail

APP_DIR="${APP_DIR:-/srv/saq-oga}"
BRANCH="${DEPLOY_BRANCH:-production}"

cd "$APP_DIR" || exit 1
git fetch --quiet origin "$BRANCH" || { echo "!! $(date -Is) fetch origin/$BRANCH failed"; exit 1; }
target="$(git rev-parse "origin/$BRANCH")"
[ "$target" = "$(git rev-parse HEAD)" ] && exit 0
[ "$target" = "$(cat .deploy-failed 2>/dev/null)" ] && exit 0

# Стенды SAQ на одном сервере собираются по очереди: общий замок с профконтролем и СУР
LOCK=/tmp/saq-stands-build.lock
[ -e "$LOCK" ] || (umask 000; : > "$LOCK") 2>/dev/null || true
if exec 9<"$LOCK" && flock -w 1800 9; then :; else echo "!! $(date -Is) нет общей блокировки сборок, выкатка без очереди"; fi

script="$(mktemp /tmp/saq-oga-deploy.XXXXXX.sh)"
trap 'rm -f -- "$script"' EXIT
git show "$target:deploy/cd/deploy.sh" > "$script" || exit 1
if bash "$script" "$target"; then
  rm -f .deploy-failed
else
  echo "$target" > .deploy-failed
  echo "!! $(date -Is) DEPLOY FAILED ${target:0:8}"
fi
