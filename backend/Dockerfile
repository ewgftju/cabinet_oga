# syntax=docker/dockerfile:1.7

FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY requirements/base.txt /tmp/requirements/base.txt
COPY vendor/ /tmp/vendor/
# saq-platform (служебные токены SAQ ID) не публикуется — всегда wheel saq_platform-*.whl из backend/vendor/.
# Корпоративный CA (необязательный секрет corporate_ca) нужен за TLS-прокси.
RUN --mount=type=secret,id=corporate_ca,required=false \
    set -e; \
    if [ -f /run/secrets/corporate_ca ]; then \
        cat /etc/ssl/certs/ca-certificates.crt /run/secrets/corporate_ca > /tmp/ca-certificates.crt; \
        export PIP_CERT=/tmp/ca-certificates.crt; \
    fi; \
    pip install --upgrade pip; \
    pip install -r /tmp/requirements/base.txt; \
    pip install "$(ls /tmp/vendor/saq_platform-*.whl | sort -V | tail -n 1)"; \
    rm -rf /tmp/ca-certificates.crt /tmp/vendor

COPY . .
COPY docker/entrypoint.sh /entrypoint.sh
RUN sed -i 's/\r$//' /entrypoint.sh && chmod +x /entrypoint.sh

EXPOSE 8000

ENTRYPOINT ["/entrypoint.sh"]
CMD ["sh", "-c", "exec gunicorn config.wsgi:application --bind 0.0.0.0:8000 --workers ${GUNICORN_WORKERS:-3} --timeout 120 --access-logfile - --error-logfile -"]
