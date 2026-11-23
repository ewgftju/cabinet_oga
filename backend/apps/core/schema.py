"""Схемы аутентификации для OpenAPI (/api/docs/)."""
from django.conf import settings
from drf_spectacular.extensions import OpenApiAuthenticationExtension


class RepresentativeSessionScheme(OpenApiAuthenticationExtension):
    target_class = "apps.accounts.authentication.RepresentativeSessionAuthentication"
    name = "representativeSession"

    def get_security_definition(self, auto_schema):
        return {
            "type": "apiKey",
            "in": "cookie",
            "name": settings.API_SESSION_COOKIE_NAME,
            "description": "HttpOnly-сессия представителя после входа через SAQ ID (realm saq-cabinet).",
        }


class ServiceTokenScheme(OpenApiAuthenticationExtension):
    target_class = "saq_platform.s2s.ServiceTokenAuthentication"
    name = "saqServiceToken"

    def get_security_definition(self, auto_schema):
        return {
            "type": "http",
            "scheme": "bearer",
            "bearerFormat": "JWT",
            "description": "Служебный токен SAQ ID (client_credentials, realm saq). Направление — по azp клиента.",
        }
