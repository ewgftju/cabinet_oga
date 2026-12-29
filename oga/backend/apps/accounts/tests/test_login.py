import time
from unittest import mock
from urllib.parse import parse_qs, urlsplit

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from django.conf import settings
from rest_framework.test import APIClient

from apps.accounts import keycloak
from apps.accounts.models import AuthSession, OidcAuthRequest, Representative
from apps.conftest import APPRAISER, STATE

pytestmark = pytest.mark.django_db

KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
DISCOVERY = {
    "authorization_endpoint": "https://id.example/realms/saq-cabinet/protocol/openid-connect/auth",
    "token_endpoint": "https://id.example/realms/saq-cabinet/protocol/openid-connect/token",
    "end_session_endpoint": "https://id.example/realms/saq-cabinet/protocol/openid-connect/logout",
    "jwks_uri": "https://id.example/realms/saq-cabinet/protocol/openid-connect/certs",
}


def id_token(nonce: str, **claims) -> str:
    now = int(time.time())
    body = {
        "iss": settings.KEYCLOAK_ISSUER, "aud": settings.KEYCLOAK_CLIENT_ID, "sub": "kc-sub-1",
        "iat": now, "exp": now + 300, "nonce": nonce, "preferred_username": STATE, "name": "Алина Сеитова",
        **claims,
    }
    return jwt.encode(body, KEY, algorithm="RS256")


@pytest.fixture
def idp():
    jwks = mock.Mock()
    jwks.get_signing_key_from_jwt.return_value.key = KEY.public_key()
    with (
        mock.patch.object(keycloak, "discovery", return_value=DISCOVERY),
        mock.patch.object(keycloak, "_jwks", return_value=jwks),
        mock.patch.object(keycloak, "_token_request") as token,
    ):
        yield token


def start_login(client: APIClient, redirect_to: str = "/inbox") -> str:
    response = client.get("/api/auth/keycloak/login", {"redirect_to": redirect_to})
    assert response.status_code == 302
    query = parse_qs(urlsplit(response["Location"]).query)
    assert query["code_challenge_method"] == ["S256"]
    return query["state"][0]


def finish(client, idp, state, **claims):
    nonce = OidcAuthRequest.objects.get(state=state).nonce
    idp.return_value = {"id_token": id_token(nonce, **claims), "access_token": "a", "refresh_token": "r",
                        "expires_in": 300}
    return client.get("/api/auth/keycloak/callback", {"code": "c", "state": state})


def test_login_links_representative_by_object_bin(directory, idp):
    client = APIClient()
    response = finish(client, idp, start_login(client))
    assert response.status_code == 302
    assert response["Location"] == "http://testserver/inbox"
    cookie = response.cookies[settings.API_SESSION_COOKIE_NAME]
    assert cookie["httponly"] and cookie["samesite"] == "Lax"
    me = client.get("/api/auth/me").json()
    assert me["profile"]["id"] == STATE and me["profile"]["actor"] == "Алина Сеитова"
    assert Representative.objects.get().subject == "kc-sub-1"


def test_login_denied_without_directory_object(directory, idp):
    client = APIClient()
    response = finish(client, idp, start_login(client), preferred_username="999999999999")
    assert response["Location"] == "http://testserver/?auth_error=not_linked"
    assert not AuthSession.objects.exists()


def test_login_rejects_replayed_state_wrong_nonce_and_external_redirect(directory, idp):
    client = APIClient()
    state = start_login(client, redirect_to="//evil.example/x")
    assert OidcAuthRequest.objects.get(state=state).redirect_target == "/"
    nonce = OidcAuthRequest.objects.get(state=state).nonce
    idp.return_value = {"id_token": id_token("other-" + nonce)}
    assert client.get("/api/auth/keycloak/callback", {"code": "c", "state": state})["Location"].endswith(
        "auth_error=failed"
    )
    assert client.get("/api/auth/keycloak/callback", {"code": "c", "state": state})["Location"].endswith(
        "auth_error=failed"
    )
    state = start_login(client)
    response = finish(client, idp, state, iss="https://evil.example/realms/saq-cabinet")
    assert response["Location"].endswith("auth_error=failed")


def test_appraiser_logs_in_by_iin(directory, idp):
    client = APIClient()
    finish(client, idp, start_login(client), preferred_username=APPRAISER, sub="kc-appraiser")
    assert client.get("/api/auth/me").json()["profile"]["idType"] == "iin"


def test_expired_access_token_is_refreshed_or_session_ends(directory, idp):
    client = APIClient()
    finish(client, idp, start_login(client))
    AuthSession.objects.update(access_token_expires_at="2000-01-01T00:00:00Z")
    idp.return_value = {"access_token": "a2", "refresh_token": "r2", "expires_in": 300}
    assert client.get("/api/auth/me").status_code == 200
    assert AuthSession.objects.get().access_token == "a2"
    AuthSession.objects.update(access_token_expires_at="2000-01-01T00:00:00Z")
    idp.side_effect = keycloak.TokenExchangeError("revoked")
    assert client.get("/api/auth/me").status_code == 401
    assert not AuthSession.objects.exists()


def test_logout_ends_session_in_saq_id(directory, idp):
    client = APIClient()
    finish(client, idp, start_login(client))
    response = client.post("/api/auth/logout")
    assert response.json()["redirectTo"].startswith(DISCOVERY["end_session_endpoint"])
    assert not AuthSession.objects.exists()
    assert client.get("/api/auth/me").status_code == 401


def test_methods(settings):
    response = APIClient().get("/api/auth/methods").json()
    assert response == {"keycloak": True}
