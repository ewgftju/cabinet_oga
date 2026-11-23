from urllib.parse import urlsplit

from django.conf import settings
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import PermissionDenied

from . import keycloak
from .sessions import session_from_request

_SAFE = {"GET", "HEAD", "OPTIONS"}


def _check_same_origin(request) -> None:
    """Cookie сессии — SameSite=Lax; изменяющие запросы дополнительно сверяются по Origin."""
    if request.method in _SAFE:
        return
    if request.headers.get("Sec-Fetch-Site") == "cross-site":
        raise PermissionDenied("cross_site")
    origin = request.headers.get("Origin")
    if not origin:
        return
    allowed = {request.get_host(), urlsplit(settings.APP_BASE_URL).netloc}
    if urlsplit(origin).netloc not in allowed:
        raise PermissionDenied("cross_site")


class RepresentativeSessionAuthentication(BaseAuthentication):
    """HttpOnly cookie сессии кабинета. request.user — представитель, request.auth — сессия."""

    def authenticate(self, request):
        session = session_from_request(request)
        if session is None:
            return None
        representative = session.representative
        if not representative.is_active:
            session.delete()
            return None
        try:
            keycloak.ensure_fresh_access_token(session)
        except keycloak.KeycloakError:
            session.delete()
            return None
        _check_same_origin(request)
        return representative, session

    def authenticate_header(self, request):
        return 'Cookie realm="saq-oga"'
