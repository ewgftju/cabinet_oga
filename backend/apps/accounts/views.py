import secrets
from datetime import timedelta

from django.conf import settings
from django.http import HttpResponseRedirect
from django.utils import timezone
from django.utils.http import url_has_allowed_host_and_scheme
from drf_spectacular.utils import extend_schema
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.auditlog.facade import AuditLogger
from apps.cabinet.services import Actor, profile_json

from . import keycloak
from .models import OidcAuthRequest
from .sessions import clear_session_cookie, create_session, session_from_request, set_session_cookie

_TARGET_LIMIT = OidcAuthRequest._meta.get_field("redirect_target").max_length


def _app_url(path: str = "/", **query) -> str:
    base = settings.APP_BASE_URL.rstrip("/")
    suffix = "&".join(f"{k}={v}" for k, v in query.items())
    return base + path + (("?" + suffix) if suffix else "")


def _safe_target(value: str) -> str:
    """Только путь внутри кабинета: внешний адрес, //host и /\\host заменяются корнем."""
    if (
        not value.startswith("/")
        or len(value) > _TARGET_LIMIT
        or any(ord(char) < 32 or ord(char) == 127 for char in value)
    ):
        return "/"
    return value if url_has_allowed_host_and_scheme(value, allowed_hosts=None) else "/"


def actor_of(request) -> Actor:
    return Actor(id=request.user.subject, name=request.user.full_name)


@extend_schema(exclude=True)
class MethodsView(APIView):
    """Включён ли вход через SAQ ID."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        return Response({"keycloak": keycloak.enabled()})


@extend_schema(exclude=True)
class MeView(APIView):
    def get(self, request):
        session = request.auth
        return Response(
            {
                "profile": profile_json(request.user.represented, actor_of(request)),
                "provider": session.provider,
            }
        )


@extend_schema(exclude=True)
class LoginView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        if not keycloak.enabled():
            return HttpResponseRedirect(_app_url(auth_error="off"))
        verifier, state, nonce = keycloak.code_verifier(), secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        try:
            url = keycloak.authorization_url(state=state, challenge=keycloak.code_challenge(verifier), nonce=nonce)
        except keycloak.KeycloakUnavailableError:
            return HttpResponseRedirect(_app_url(auth_error="unavailable"))
        OidcAuthRequest.objects.filter(created_at__lt=timezone.now() - settings.OIDC_AUTH_REQUEST_TTL).delete()
        OidcAuthRequest.objects.create(
            state=state,
            code_verifier=verifier,
            nonce=nonce,
            redirect_target=_safe_target(request.query_params.get("redirect_to", "")),
        )
        return HttpResponseRedirect(url)


@extend_schema(exclude=True)
class CallbackView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        code, state = request.query_params.get("code"), request.query_params.get("state")
        issuer = request.query_params.get("iss")
        if request.query_params.get("error") or not code or not state:
            return HttpResponseRedirect(_app_url(auth_error="failed"))
        auth_request = OidcAuthRequest.objects.filter(state=state).first()
        if auth_request is None or (issuer and issuer != settings.KEYCLOAK_ISSUER):
            return HttpResponseRedirect(_app_url(auth_error="failed"))
        auth_request.delete()
        if timezone.now() - auth_request.created_at > settings.OIDC_AUTH_REQUEST_TTL:
            return HttpResponseRedirect(_app_url(auth_error="expired"))
        try:
            tokens = keycloak.exchange_code(code=code, verifier=auth_request.code_verifier)
            claims = keycloak.decode_id_token(id_token=tokens["id_token"], nonce=auth_request.nonce)
            representative = keycloak.link_representative(claims)
        except keycloak.LoginDenied as exc:
            AuditLogger.business(action="auth.login", outcome="failure", error_type=exc.reason)
            return HttpResponseRedirect(_app_url(auth_error=exc.reason))
        except keycloak.KeycloakUnavailableError:
            return HttpResponseRedirect(_app_url(auth_error="unavailable"))
        except (keycloak.TokenExchangeError, KeyError):
            return HttpResponseRedirect(_app_url(auth_error="failed"))
        session = create_session(
            representative,
            "keycloak",
            access_token=tokens.get("access_token", ""),
            refresh_token=tokens.get("refresh_token", ""),
            id_token=tokens.get("id_token", ""),
            access_token_expires_at=timezone.now() + timedelta(seconds=tokens.get("expires_in", 0)),
        )
        AuditLogger.business(action="auth.login", outcome="success", actor=representative,
                             object=representative.represented)
        response = HttpResponseRedirect(_app_url(_safe_target(auth_request.redirect_target or "/")))
        set_session_cookie(response, session)
        return response


@extend_schema(exclude=True)
class LogoutView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        session = session_from_request(request)
        redirect_to = settings.APP_BASE_URL
        if session is not None:
            id_token = session.id_token if session.provider == "keycloak" else ""
            AuditLogger.business(action="auth.logout", outcome="success", actor=session.representative)
            session.delete()
            if id_token and keycloak.enabled():
                try:
                    redirect_to = keycloak.end_session_url(id_token)
                except keycloak.KeycloakUnavailableError:
                    pass
        response = Response({"redirectTo": redirect_to})
        clear_session_cookie(response)
        return response
