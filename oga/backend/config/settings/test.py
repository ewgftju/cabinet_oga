"""Изолированные тесты без внешних сервисов. По умолчанию SQLite в памяти; OGA_TEST_DATABASE_URL —
PostgreSQL (CI и проверка выкатки: блокировки строк и ON CONFLICT как в рабочем контуре)."""
import os
import tempfile

import environ

os.environ.setdefault("DJANGO_SECRET_KEY", "test-only-secret")

from .base import *  # noqa: E402,F401,F403

_test_db = os.environ.get("OGA_TEST_DATABASE_URL")
DATABASES = {  # noqa: F405
    "default": environ.Env.db_url_config(_test_db)
    if _test_db
    else {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}
}
MEDIA_ROOT = tempfile.mkdtemp(prefix="oga-test-media-")
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
}
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
ALLOWED_HOSTS = ["testserver"]
APP_BASE_URL = "http://testserver/"
KEYCLOAK_ISSUER = "https://id.example/realms/saq-cabinet"
KEYCLOAK_PUBLIC_URL = "https://id.example"
KEYCLOAK_REDIRECT_URI = "http://testserver/api/auth/keycloak/callback"
SAQ_NOTIFICATIONS_URL = ""
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
DATABASES["audit_log"] = {**DATABASES["default"], "TEST": {"MIRROR": "default"}}  # noqa: F405
MIDDLEWARE = [m for m in MIDDLEWARE if "whitenoise" not in m]  # noqa: F405
