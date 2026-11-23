#!/bin/sh
# Выполняется один раз при первой инициализации пустого data-каталога.
# Создаёт роль и базу Django, роль резервного копирования (только чтение) и, если заданы подсети,
# ограничивает удалённые подключения в pg_hba.conf. Повторный запуск безопасен.
set -eu

psql --set ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
    --set role_name="$SAQ_DB_USER" --set role_password="$SAQ_DB_PASSWORD" --set database_name="$SAQ_DB_NAME" <<-'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'role_name', :'role_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'role_name') \gexec
SELECT format('CREATE DATABASE %I OWNER %I', :'database_name', :'role_name')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'database_name') \gexec
SQL

if [ -n "${BACKUP_DB_PASSWORD:-}" ]; then
    psql --set ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
        --set backup_user="${BACKUP_DB_USER:-saq_oga_backup}" --set backup_password="$BACKUP_DB_PASSWORD" <<-'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'backup_user', :'backup_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'backup_user') \gexec
SELECT format('GRANT pg_read_all_data TO %I', :'backup_user') \gexec
SQL
fi

# Отдельный хост БД: подключения только с app-хоста и backup-хоста (CIDR из env)
if [ -n "${SAQ_APP_CIDR:-}" ]; then
    {
        echo "# Сформировано при первой инициализации БД Кабинета ОГА"
        echo "local all all trust"
        echo "host $SAQ_DB_NAME $SAQ_DB_USER $SAQ_APP_CIDR scram-sha-256"
        if [ -n "${BACKUP_CIDR:-}" ]; then
            echo "host $SAQ_DB_NAME ${BACKUP_DB_USER:-saq_oga_backup} $BACKUP_CIDR scram-sha-256"
        fi
    } > "$PGDATA/pg_hba.conf"
fi
