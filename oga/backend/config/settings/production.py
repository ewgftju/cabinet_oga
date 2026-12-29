from .base import *  # noqa: F401,F403

DEBUG = False

SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_SSL_REDIRECT = env.bool("DJANGO_SECURE_SSL_REDIRECT", default=True)  # noqa: F405
# Модули SAQ обращаются к api/integration/ по HTTP внутри saq-net, без X-Forwarded-Proto
SECURE_REDIRECT_EXEMPT = [r"^api/integration/", r"^api/health/"]
SESSION_COOKIE_SECURE = env.bool("API_SESSION_COOKIE_SECURE", default=True)  # noqa: F405
CSRF_COOKIE_SECURE = SESSION_COOKIE_SECURE
SECURE_HSTS_SECONDS = 60 * 60 * 24 * 30
SECURE_HSTS_INCLUDE_SUBDOMAINS = True

STORAGES["default"] = {  # noqa: F405
    "BACKEND": "storages.backends.s3.S3Storage",
    "OPTIONS": {
        "access_key": env("MINIO_ACCESS_KEY"),  # noqa: F405
        "secret_key": env("MINIO_SECRET_KEY"),  # noqa: F405
        "bucket_name": env("MINIO_BUCKET", default="saq-oga"),  # noqa: F405
        "endpoint_url": env("MINIO_ENDPOINT_URL"),  # noqa: F405
        "default_acl": "private",
        "querystring_auth": True,
        "file_overwrite": False,
    },
}

# «Возражения» в сети платформы SAQ: адрес по умолчанию, чтобы подача жалоб работала без правки окружения стенда
OBJECTIONS_API_URL = env(  # noqa: F405
    "OBJECTIONS_API_URL", default="http://objections-backend:8000/api/integration/v1"
)

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "root": {"handlers": ["console"], "level": "INFO"},
}

# Без SAQ ID кабинет в рабочем контуре не запускается: вход представителей и служебные токены модулей
_REQUIRED = ("KEYCLOAK_ISSUER", "KEYCLOAK_CLIENT_SECRET", "KEYCLOAK_REDIRECT_URI", "KEYCLOAK_PUBLIC_URL")
_missing = [name for name in _REQUIRED if not globals()[name]]
if _missing:
    from django.core.exceptions import ImproperlyConfigured

    raise ImproperlyConfigured("Не заданы переменные окружения: " + ", ".join(_missing))
