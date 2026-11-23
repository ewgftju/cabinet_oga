"""Обращения к saq-notifications служебным токеном SAQ ID клиента KEYCLOAK_CLIENT_ID (saq_platform.s2s)."""
from urllib.parse import urlsplit

import httpx
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from saq_platform.s2s import service_headers

LOOPBACK = {"localhost", "127.0.0.1", "::1"}


def enabled() -> bool:
    return bool(settings.SAQ_NOTIFICATIONS_URL)


def _local_http(parsed) -> bool:
    return settings.SAQ_ALLOW_INSECURE_LOCAL and parsed.scheme == "http" and parsed.hostname in LOOPBACK


def validate_configuration() -> None:
    """HTTPS; HTTP — только к имени сервиса в saq-net (без точки) или к localhost на локальном стенде."""
    parsed = urlsplit(settings.SAQ_NOTIFICATIONS_URL)
    host = parsed.hostname or ""
    service_http = parsed.scheme == "http" and "." not in host and host not in LOOPBACK
    if (parsed.scheme != "https" and not service_http and not _local_http(parsed)) or not host or parsed.username:
        raise ImproperlyConfigured("SAQ_NOTIFICATIONS_URL: HTTPS, HTTP к имени сервиса в saq-net или localhost")


def validate_target(url: str) -> None:
    """Ссылка в уведомлении ведёт в кабинет: saq-notifications принимает только HTTPS-адреса."""
    parsed = urlsplit(url)
    if (parsed.scheme != "https" and not _local_http(parsed)) or not parsed.hostname or parsed.username:
        raise ImproperlyConfigured("APP_BASE_URL должен быть HTTPS-адресом кабинета для ссылок в уведомлениях")


def _base() -> str:
    return settings.SAQ_NOTIFICATIONS_URL.rstrip("/")


def publish(payload: dict) -> httpx.Response:
    validate_configuration()
    return httpx.post(_base() + "/api/v1/events/", json=payload, headers=service_headers(), timeout=10,
                      follow_redirects=False)


def feed_request(method: str, path: str, *, recipient_bin: str, params=None, body=None) -> httpx.Response:
    """Лента объекта: БИН берётся из привязки учётки представителя, а не из запроса браузера."""
    validate_configuration()
    headers = {**service_headers(), "X-Recipient-Bin": recipient_bin}
    return httpx.request(method, _base() + "/api/v1/notifications/" + path, headers=headers, params=params,
                         json=body, timeout=10, follow_redirects=False)
