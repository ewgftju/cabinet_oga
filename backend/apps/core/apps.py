from django.apps import AppConfig


class CoreConfig(AppConfig):
    name = "apps.core"

    def ready(self):
        from . import schema  # noqa: F401  регистрирует схемы аутентификации OpenAPI
