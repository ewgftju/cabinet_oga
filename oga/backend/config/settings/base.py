from datetime import timedelta
from pathlib import Path

import environ

BASE_DIR = Path(__file__).resolve().parent.parent.parent

env = environ.Env()
environ.Env.read_env(BASE_DIR / ".env")

SECRET_KEY = env("DJANGO_SECRET_KEY")
DEBUG = env.bool("DJANGO_DEBUG", default=False)
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS", default=[])

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "drf_spectacular",
    "apps.core",
    "apps.directory",
    "apps.accounts",
    "apps.cabinet",
    "apps.notifications",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

DATABASES = {
    "default": env.db("DATABASE_URL", default="postgres://postgres@127.0.0.1:5432/saq_cabinet_oga"),
}

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 10}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "ru"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True
# Календарные даты кабинета (дата исполнения «не позднее сегодня») — по времени Казахстана
CABINET_TIME_ZONE = "Asia/Almaty"

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_ROOT = BASE_DIR / "media"
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Источник передаёт PDF до 20 МБ в base64 внутри JSON (~27 МБ)
DATA_UPLOAD_MAX_MEMORY_SIZE = 30 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 10 * 1024 * 1024

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["apps.accounts.authentication.RepresentativeSessionAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["apps.accounts.permissions.IsRepresentative"],
    "DEFAULT_PARSER_CLASSES": [
        "rest_framework.parsers.JSONParser",
        "rest_framework.parsers.MultiPartParser",
    ],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "UNAUTHENTICATED_USER": None,
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
        "rest_framework.throttling.ScopedRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": env("OGA_THROTTLE_ANON", default="120/min"),
        "user": env("OGA_THROTTLE_USER", default="600/min"),
        "responses": env("OGA_THROTTLE_RESPONSES", default="30/min"),
        "notifications": env("OGA_THROTTLE_NOTIFICATIONS", default="120/min"),
        "integration": env("OGA_THROTTLE_INTEGRATION", default="3000/min"),
    },
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "EXCEPTION_HANDLER": "apps.core.exceptions.exception_handler",
}

SPECTACULAR_SETTINGS = {
    "TITLE": "SAQ — Кабинет ОГА API",
    "DESCRIPTION": "Кабинет представителя объекта и приём документов от модулей ВГА, СВА и профконтроля.",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
}

# --- Публичный адрес SPA (переходы после входа и выхода, проверка Origin)
APP_BASE_URL = env("APP_BASE_URL", default="http://127.0.0.1:5173/")

# --- Сессия представителя
SESSION_COOKIE_NAME = "saq_oga_admin_session"  # только Django admin
API_SESSION_COOKIE_NAME = "saq_oga_session"
API_SESSION_COOKIE_SECURE = env.bool("API_SESSION_COOKIE_SECURE", default=not DEBUG)
API_SESSION_MAX_AGE = timedelta(hours=12)
OIDC_AUTH_REQUEST_TTL = timedelta(minutes=10)

# --- SAQ ID: вход представителей объектов (realm saq-cabinet). Пусто — вход через SAQ ID выключен
KEYCLOAK_ISSUER = env("KEYCLOAK_ISSUER", default="")
KEYCLOAK_CLIENT_ID = env("KEYCLOAK_CLIENT_ID", default="saq-oga")
KEYCLOAK_CLIENT_SECRET = env("KEYCLOAK_CLIENT_SECRET", default="")
KEYCLOAK_REDIRECT_URI = env("KEYCLOAK_REDIRECT_URI", default="")
KEYCLOAK_POST_LOGOUT_REDIRECT_URI = env("KEYCLOAK_POST_LOGOUT_REDIRECT_URI", default="")
# Адрес Keycloak изнутри сети (обмен кода, ключи), если отличается от публичного
KEYCLOAK_INTERNAL_URL = env("KEYCLOAK_INTERNAL_URL", default="")
# Claim с БИН/ИИН объекта; в realm saq-cabinet логин учётки — БИН (ИИН оценщика)
OGA_OBJECT_CLAIM = env("OGA_OBJECT_CLAIM", default="preferred_username")

# --- Служебные токены SAQ ID (saq_platform.s2s) от модулей-источников, realm saq.
# iss = KEYCLOAK_PUBLIC_URL/realms/saq; azp служебного клиента -> направление кабинета
KEYCLOAK_PUBLIC_URL = env("KEYCLOAK_PUBLIC_URL", default="").rstrip("/")
SERVICE_CLIENTS = env.dict(
    "OGA_SERVICE_CLIENTS",
    default={
        "saq-evga": "vga",
        "saq-sva": "sva",
        "saq-prof": "prof",
        "saq-objections": "objections",
    },
)

# Счётчики ограничения частоты общие для всех воркеров Gunicorn (manage.py createcachetable)
CACHES = {"default": {"BACKEND": "django.core.cache.backends.db.DatabaseCache", "LOCATION": "oga_cache"}}

# --- saq-notifications: «Поступил документ» объекту и лента уведомлений в кабинете.
# Адрес — HTTPS или http://<имя сервиса в saq-net>. Пусто — уведомления выключены
SAQ_NOTIFICATIONS_URL = env("SAQ_NOTIFICATIONS_URL", default="")
# Только локальный стенд: HTTP к localhost и HTTP-ссылки на кабинет в уведомлениях
SAQ_ALLOW_INSECURE_LOCAL = env.bool("SAQ_ALLOW_INSECURE_LOCAL", default=False)

# --- Модуль «Возражения»: приём жалоб объекта (POST <адрес>/appeals/ служебным токеном saq-oga).
# В saq-net — http://objections-backend:8000/api/integration/v1. Пусто — подача жалоб недоступна
OBJECTIONS_API_URL = env("OBJECTIONS_API_URL", default="")
OBJECTIONS_TIMEOUT = env.int("OBJECTIONS_TIMEOUT", default=90)

# Журнал аудита (HTTP и бизнес-действия): та же БД, отдельное autocommit-соединение
from apps.auditlog.settings import configure as _configure_auditlog  # noqa: E402

_configure_auditlog(globals())
