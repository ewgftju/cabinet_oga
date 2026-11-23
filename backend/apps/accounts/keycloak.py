"""Вход представителя через SAQ ID (realm saq-cabinet): authorization code + PKCE, как в модулях SAQ."""
import base64
import hashlib
import re
import secrets
import time
from typing import Any

import httpx
import jwt
from django.conf import settings
from django.utils import timezone

_DISCOVERY_TTL_SECONDS = 6 * 60 * 60
_TWELVE_DIGITS = re.compile(r"\d{12}")

_discovery_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_jwks_clients: dict[str, jwt.PyJWKClient] = {}


class KeycloakError(RuntimeError):
    pass


class TokenExchangeError(KeycloakError):
    pass


class KeycloakUnavailableError(KeycloakError):
    pass


class LoginDenied(KeycloakError):
    """Кабинет не впускает по токену SAQ ID; reason уходит в SPA как ?auth_error="""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def enabled() -> bool:
    return bool(settings.KEYCLOAK_ISSUER)


def _internal(url: str) -> str:
    """Запросы бэкенда — по внутреннему адресу Keycloak, браузер — по публичному."""
    if not settings.KEYCLOAK_INTERNAL_URL or "/realms/" not in url:
        return url
    return settings.KEYCLOAK_INTERNAL_URL.rstrip("/") + "/realms/" + url.split("/realms/", 1)[1]


def discovery() -> dict[str, Any]:
    issuer = settings.KEYCLOAK_ISSUER
    now = time.monotonic()
    cached = _discovery_cache.get(issuer)
    if cached is not None and now - cached[0] < _DISCOVERY_TTL_SECONDS:
        return cached[1]
    try:
        response = httpx.get(_internal(f"{issuer}/.well-known/openid-configuration"), timeout=10.0)
        response.raise_for_status()
    except httpx.HTTPError as exc:
        if cached is not None:
            return cached[1]
        raise KeycloakUnavailableError(f"Keycloak discovery request failed: {exc}") from exc
    _discovery_cache[issuer] = (now, response.json())
    return _discovery_cache[issuer][1]


def _jwks() -> jwt.PyJWKClient:
    issuer = settings.KEYCLOAK_ISSUER
    if issuer not in _jwks_clients:
        _jwks_clients[issuer] = jwt.PyJWKClient(_internal(discovery()["jwks_uri"]), cache_keys=True)
    return _jwks_clients[issuer]


def code_verifier() -> str:
    return secrets.token_urlsafe(64)


def code_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def authorization_url(*, state: str, challenge: str, nonce: str) -> str:
    params = {
        "client_id": settings.KEYCLOAK_CLIENT_ID,
        "response_type": "code",
        "scope": "openid profile",
        "redirect_uri": settings.KEYCLOAK_REDIRECT_URI,
        "state": state,
        "nonce": nonce,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    return f"{discovery()['authorization_endpoint']}?{httpx.QueryParams(params)}"


def end_session_url(id_token_hint: str) -> str:
    params = {
        "id_token_hint": id_token_hint,
        "post_logout_redirect_uri": settings.KEYCLOAK_POST_LOGOUT_REDIRECT_URI or settings.APP_BASE_URL,
        "client_id": settings.KEYCLOAK_CLIENT_ID,
    }
    return f"{discovery()['end_session_endpoint']}?{httpx.QueryParams(params)}"


def _token_request(data: dict) -> dict[str, Any]:
    payload = {**data, "client_id": settings.KEYCLOAK_CLIENT_ID, "client_secret": settings.KEYCLOAK_CLIENT_SECRET}
    try:
        response = httpx.post(_internal(discovery()["token_endpoint"]), data=payload, timeout=10.0)
    except httpx.HTTPError as exc:
        raise KeycloakUnavailableError(str(exc)) from exc
    if response.status_code != 200:
        raise TokenExchangeError(response.text)
    return response.json()


def exchange_code(*, code: str, verifier: str) -> dict[str, Any]:
    return _token_request(
        {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": settings.KEYCLOAK_REDIRECT_URI,
            "code_verifier": verifier,
        }
    )


def decode_id_token(*, id_token: str, nonce: str) -> dict[str, Any]:
    try:
        key = _jwks().get_signing_key_from_jwt(id_token).key
        claims = jwt.decode(
            id_token,
            key,
            algorithms=["RS256"],
            audience=settings.KEYCLOAK_CLIENT_ID,
            issuer=settings.KEYCLOAK_ISSUER,
            options={"require": ["exp", "iss", "aud", "sub"]},
        )
    except jwt.PyJWTError as exc:
        raise TokenExchangeError(f"id_token validation failed: {exc}") from exc
    if claims.get("nonce") != nonce:
        raise TokenExchangeError("nonce_mismatch")
    return claims


def ensure_fresh_access_token(session) -> None:
    """Сессия SAQ ID живёт, пока обновляется токен: заблокированная в SAQ ID учётка теряет доступ."""
    if session.provider != "keycloak":
        return
    if session.access_token_expires_at is None or session.access_token_expires_at > timezone.now():
        return
    tokens = _token_request({"grant_type": "refresh_token", "refresh_token": session.refresh_token})
    session.access_token = tokens.get("access_token", session.access_token)
    session.refresh_token = tokens.get("refresh_token", session.refresh_token)
    session.access_token_expires_at = timezone.now() + timezone.timedelta(seconds=tokens.get("expires_in", 0))
    session.save(update_fields=["access_token", "refresh_token", "access_token_expires_at"])


def _full_name(claims: dict[str, Any]) -> str:
    name = (claims.get("name") or "").strip()
    if not name:
        name = " ".join(part for part in (claims.get("family_name"), claims.get("given_name")) if part).strip()
    return (name or claims.get("preferred_username") or claims["sub"])[:255]


def link_representative(claims: dict[str, Any]):
    """Учётка привязана к объекту по БИН/ИИН из claim OGA_OBJECT_CLAIM; карточка — из справочника SAQ."""
    from apps.directory.models import SaqObject

    from .models import Representative

    object_id = str(claims.get(settings.OGA_OBJECT_CLAIM) or "")
    represented = SaqObject.objects.filter(pk=object_id).first() if _TWELVE_DIGITS.fullmatch(object_id) else None
    if represented is None:
        raise LoginDenied("not_linked")
    representative, _ = Representative.objects.update_or_create(
        issuer=claims["iss"],
        subject=claims["sub"],
        defaults={"represented": represented, "full_name": _full_name(claims)},
    )
    if not representative.is_active:
        raise LoginDenied("blocked")
    return representative
