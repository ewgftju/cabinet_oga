#!/bin/sh
set -eu

attempt=1
until python manage.py shell -c "from django.db import connection; connection.ensure_connection()" >/dev/null 2>&1; do
  if [ "$attempt" -ge "${DATABASE_WAIT_ATTEMPTS:-60}" ]; then
    echo "Database is unavailable after $attempt attempts" >&2
    exit 1
  fi
  echo "Database is unavailable; retrying ($attempt/${DATABASE_WAIT_ATTEMPTS:-60})" >&2
  attempt=$((attempt + 1))
  sleep "${DATABASE_WAIT_INTERVAL:-2}"
done

python manage.py migrate --noinput
python manage.py createcachetable
python manage.py collectstatic --noinput

# Начальная загрузка справочника объектов SAQ (JSON), если смонтирован; повтор обновляет карточки.
# В рабочем режиме карточки приходят от модулей-источников вместе с доставкой.
if [ -n "${OGA_DIRECTORY_FILE:-}" ]; then
  python manage.py import_directory "$OGA_DIRECTORY_FILE"
fi

exec "$@"
