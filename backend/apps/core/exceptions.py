"""Ошибки API в одном виде: {"error": "<сообщение на языке запроса>", "code": "<ключ>"}"""
from rest_framework import exceptions, status
from rest_framework.views import exception_handler as drf_exception_handler

from .i18n import MESSAGES, language, t


class Problem(exceptions.APIException):
    """Ошибка с ключом сообщения (apps.core.i18n.MESSAGES) и HTTP-статусом."""

    def __init__(self, status_code: int, key: str):
        super().__init__(key)
        self.status_code = status_code
        self.key = key


def invalid(key: str) -> Problem:
    return Problem(status.HTTP_400_BAD_REQUEST, key)


def not_found() -> Problem:
    return Problem(status.HTTP_404_NOT_FOUND, "not_found")


_BY_STATUS = {
    401: "unauthorized",
    403: "forbidden",
    404: "route_not_found",
    405: "method_not_allowed",
    413: "too_large",
    415: "unsupported_media",
    429: "throttled",
}


def _key(exc, status_code: int) -> str:
    if isinstance(exc, Problem):
        return exc.key
    if isinstance(exc, exceptions.ParseError):
        return "invalid_json"
    if isinstance(exc, exceptions.ValidationError):
        return "invalid_fields"
    detail = getattr(exc, "detail", None)
    # PermissionDenied/AuthenticationFailed с ключом сообщения (cross_site, service_token)
    if isinstance(detail, str) and detail in MESSAGES:
        return detail
    return _BY_STATUS.get(status_code, "server_error")


def exception_handler(exc, context):
    response = drf_exception_handler(exc, context)
    if response is None:
        return None
    request = context.get("request")
    key = _key(exc, response.status_code)
    if key == "unauthorized" and request is not None and request.path.startswith("/api/integration/"):
        key = "service_token"
    response.data = {"error": t(key, language(request)), "code": key}
    response["Cache-Control"] = "no-store"
    return response
