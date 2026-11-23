# Развёртывание Кабинета ОГА

## Сервисы

| Сервис | Файл | Назначение |
| --- | --- | --- |
| `postgres` | `compose/db.yml` | PostgreSQL 16, база `saq_cabinet_oga`, роль бэкапа только на чтение, `pg_hba` по подсетям |
| `minio` + `minio-init` | `compose/storage.yml` | S3 печатных форм и вложений. Bucket `saq-oga` с версионированием; пользователь приложения без права удаления; пользователь бэкапа только на чтение |
| `backend` | `compose/backend.yml` | Django + Gunicorn, в `saq-net` — `oga-backend` |
| `housekeeping-worker` | `compose/backend.yml` | Ежечасная очистка истёкших сессий и незавершённых входов |
| `notifications-worker` | `compose/backend.yml` | Доставка outbox в saq-notifications (профиль `notifications`) |
| `frontend` | `compose/frontend.yml` | Nginx: SPA с CSP, прокси `/api/`, `/admin/`, `/static/` |
| `backup` | `compose/backup.yml` | pg_dump + зеркало bucket с контрольными суммами и сроком хранения (профиль `backup`) |

Каждый файл можно запускать на отдельном хосте. `docker-compose.yml` в корне собирает их в один стек.

## Одна машина

```sh
git clone <repo> /srv/saq-oga && cd /srv/saq-oga
cp deploy/.env.example deploy/.env           # заменить CHANGE_ME и адреса, chmod 600
docker network create saq-net                # если сети платформы SAQ ещё нет
sudo mkdir -p /srv/saq-oga-backups && sudo touch /srv/saq-oga-backups/.saq-storage-ready
docker compose --env-file deploy/.env up --build -d
docker compose --env-file deploy/.env ps
docker compose --env-file deploy/.env exec backend python manage.py createsuperuser   # доступ к /admin/
```

Перед nginx должен стоять HTTPS-шлюз. Шаблон уже настроен на HTTPS: `SAQ_PROXY_PROTO=https`, Secure-cookie, редирект на HTTPS. В админке данные дел, документов, отметок и журнал аудита доступны только для чтения. Доступ к `/admin/` лучше ограничить на шлюзе сетью администраторов.

## Несколько хостов (app / db / data / backup)

| Хост | Что запускать | Переменные |
| --- | --- | --- |
| db | `compose/db.yml` | `POSTGRES_BIND_ADDRESS` — внутренний IP; `SAQ_APP_CIDR` и `BACKUP_CIDR` — адреса app- и backup-хоста `/32` |
| data | `compose/storage.yml` | `MINIO_BIND_ADDRESS` — внутренний IP; `BACKUP_MINIO_*` — пользователь бэкапа |
| app | `compose/backend.yml` + `compose/frontend.yml` | `SAQ_DB_HOST`, `MINIO_ENDPOINT_URL` — адреса db и data |
| backup | `compose/backup.yml` | `BACKUP_DB_HOST`, `BACKUP_MINIO_ENDPOINT_URL` |

Сетевые доступы:

| Источник | Назначение | Порт |
| --- | --- | --- |
| Пользователи | app | 443 |
| app | SAQ ID | его порт (OIDC и служебные токены) |
| app | db | 5432 |
| app | data | 9000 |
| backup | db | 5432 |
| backup | data | 9000 |
| Модули ЭВГА, СВА, профконтроль, СУР, Возражения | app (`oga-backend:8000` в `saq-net` или HTTPS-шлюз) | — |
| app | saq-notifications | его порт |

`pg_hba.conf` формируется при первой инициализации пустого тома. Если подсети изменились, правьте его на хосте db.

## SAQ ID

1. **Вход представителей.** В realm `saq-cabinet` заведите конфиденциальный клиент `saq-oga` с PKCE (S256):
   - redirect URI — `<OGA_PUBLIC_URL>/api/auth/keycloak/callback`;
   - post logout redirect URI — `<OGA_PUBLIC_URL>/`.

   В `.env` укажите `KEYCLOAK_ISSUER=<SAQ ID>/realms/saq-cabinet` и `KEYCLOAK_CLIENT_SECRET`. Логин учётки объекта — БИН, у оценщика — ИИН. Если привязка к объекту передаётся другим claim, укажите его в `OGA_OBJECT_CLAIM`.
2. **Служебная учётка кабинета.** В realm `saq` включите service account клиента `saq-oga` с тем же client id и секретом. Через неё кабинет обращается к saq-notifications.
3. **Модули SAQ.** Включите service accounts клиентов ЭВГА, СВА, профконтроля, СУР и «Возражений» в realm `saq` и перечислите их в `OGA_SERVICE_CLIENTS`. По умолчанию: `saq-evga=vga,saq-sva=sva,saq-prof=prof,saq-sur=sur,saq-objections=objections`. Контракт описан в [docs/integration.md](../docs/integration.md).
4. Если бэкенд обращается к Keycloak по внутреннему адресу, задайте `KEYCLOAK_INTERNAL_URL`.

Без `KEYCLOAK_ISSUER`, `KEYCLOAK_CLIENT_SECRET` и `KEYCLOAK_PUBLIC_URL` бэкенд не запустится.

## Уведомления

1. В saq-notifications заведите клиента кабинета (служебный токен `saq-oga`) с разрешённым origin `OGA_PUBLIC_URL`.
2. Укажите `SAQ_NOTIFICATIONS_URL`: HTTPS или `http://<имя сервиса>` в `saq-net`.
3. Включите профиль `notifications`.

При каждой новой версии документа кабинет ставит в outbox событие `oga.document.received` (RU/KK) со ссылкой на документ. Воркер доставляет его с повторами (до 20 попыток, растущая пауза). Ошибки данных помечаются `failed`. Такие записи видны в админке «Исходящие уведомления», там же есть действие «Повторить доставку». В кабинете колокольчик показывает общую ленту уведомлений SAQ по БИН объекта. Если сервис уведомлений не подключён, колокольчик скрыт.

## Резервное копирование

Профиль `backup` раз в `BACKUP_INTERVAL_SECONDS` создаёт в `BACKUP_ROOT/sets/<время>` дамп базы, зеркало bucket, `SHA256SUMS` и `MANIFEST`. Наборы старше `BACKUP_RETENTION_DAYS` удаляются. Healthcheck становится unhealthy, если последний успешный бэкап старше `BACKUP_MAX_AGE_SECONDS`. Без файла `.saq-storage-ready` в `BACKUP_ROOT` сервис не пишет: это защита от записи на несмонтированный диск.

Восстановление:

```sh
pg_restore --clean --if-exists -d saq_cabinet_oga <набор>/saq_cabinet_oga.dump
mc mirror <набор>/minio saq/saq-oga
```

## Автовыкатка

CI в GitHub Actions после зелёной проверки переносит `main` в ветку `production`. На сервере cron запускает `deploy/cd/poll.sh`:

```
*/2 * * * * flock -n /tmp/saq-oga-deploy.lock bash /srv/saq-oga/deploy/cd/poll.sh >> /srv/saq-oga/deploy.log 2>&1
```

`deploy.sh` выполняет шаги:

1. Сборка образов.
2. Тесты бэкенда в новом образе на PostgreSQL стенда, в отдельной базе `oga_ci`.
3. `pg_dump` рабочей базы.
4. Перезапуск backend, frontend и воркеров.
5. Проверка здоровья.

При сбое любого шага возвращаются прежние код и образы. Миграции не откатываются — для этого есть дамп из шага 3. Упавший коммит повторно не выкатывается до следующего.

## Справочник объектов

В рабочем режиме карточку получателя присылает модуль-источник вместе с доставкой (`recipientCard`). Для начальной загрузки положите JSON в `OGA_DIRECTORY_DIR` и укажите `OGA_DIRECTORY_FILE=/etc/saq-oga/objects.json`. Формат — в `deploy/directory/objects.example.json`. Карточку можно поправить в админке. Уже поступившие дела остаются в своём направлении.
