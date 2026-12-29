import importlib
import sys
from datetime import timedelta
from unittest import mock

import httpx
import pytest
from django.core.exceptions import ImproperlyConfigured
from django.core.management import call_command
from django.utils import timezone

from apps.accounts.models import AuthSession, OidcAuthRequest
from apps.auditlog.models import AuditEvent
from apps.conftest import AUDITOR, STATE
from apps.directory.models import SaqObject
from apps.notifications.management.commands.deliver_notifications import deliver_one
from apps.notifications.models import OutgoingNotification

pytestmark = pytest.mark.django_db

DELIVERIES = "/api/integration/v1/deliveries"
NEW_BIN = "000000000201"
CARD = {"idType": "bin", "sector": "private", "category": "ПАО", "name": "ТОО «Новый аудит»", "region": "г. Алматы"}


def test_source_card_creates_and_updates_recipient(db, sources, packet, login):
    body = {**packet("card-1", NEW_BIN, "notice"), "recipientCard": CARD}
    assert sources["prof"].post(DELIVERIES, body, format="json").status_code == 201
    created = SaqObject.objects.get(pk=NEW_BIN)
    assert (created.sector, created.category, created.name) == ("private", "ПАО", "ТОО «Новый аудит»")

    renamed = {**packet("card-1", NEW_BIN, "checklist", id="doc-02"), "recipientCard": {**CARD, "name": "ТОО «Аудит»"}}
    assert sources["prof"].post(DELIVERIES, renamed, format="json").status_code == 201
    assert SaqObject.objects.get(pk=NEW_BIN).name == "ТОО «Аудит»"
    assert login("new-rep", NEW_BIN).get("/api/cabinet").json()["profile"]["category"] == "ПАО"


def test_source_card_is_validated(db, sources, packet):
    for card, code in [
        ({**CARD, "sector": "private", "category": ""}, "card_invalid"),
        ({**CARD, "sector": "state"}, "card_invalid"),
        ({**CARD, "id": "000000000999"}, "card_mismatch"),
        ("not-a-card", "card_invalid"),
    ]:
        response = sources["prof"].post(DELIVERIES, {**packet("bad-card", NEW_BIN, "notice"), "recipientCard": card},
                                        format="json")
        assert (response.status_code, response.json()["code"]) == (400, code)
    # Без карточки неизвестный получатель отклоняется
    assert sources["prof"].post(DELIVERIES, packet("x", NEW_BIN, "notice"), format="json").status_code == 422
    # Карточка ВГА-объекта не открывает профконтроль
    state_card = {"idType": "bin", "sector": "state", "name": "ГУ"}
    response = sources["prof"].post(DELIVERIES, {**packet("y", NEW_BIN, "notice"), "recipientCard": state_card},
                                    format="json")
    assert response.json()["code"] == "direction_mismatch"
    assert not SaqObject.objects.filter(pk=NEW_BIN).exists()


@pytest.fixture
def notifications(settings):
    settings.SAQ_NOTIFICATIONS_URL = "http://notifications:8000"
    settings.APP_BASE_URL = "https://oga.example/"


def test_new_document_enqueues_notification_once(directory, sources, packet, notifications):
    body = packet("notify", AUDITOR, "prescription", points=[{"id": "1", "text": "т", "deadline": "2026-12-01"}])
    first = sources["prof"].post(DELIVERIES, body, format="json").json()
    sources["prof"].post(DELIVERIES, body, format="json")
    event = OutgoingNotification.objects.get()
    payload = event.payload
    assert payload["event_id"] == f"oga.document:{first['documentId']}"
    assert payload["recipient_bin"] == AUDITOR
    assert payload["category"] == "execution"
    assert payload["target_url"] == f"https://oga.example/checks/{first['caseId']}?document={first['documentId']}"
    assert payload["title"]["ru"].startswith("Поступил документ: Предписание")
    assert payload["title"]["kk"].startswith("Құжат келіп түсті: ")
    assert payload["occurred_at"] == "2026-01-10T05:00:00+00:00"


def test_rejected_delivery_does_not_notify(directory, sources, packet, notifications):
    sources["prof"].post(DELIVERIES, packet("wrong", STATE, "notice"), format="json")
    assert not OutgoingNotification.objects.exists()


def test_notifications_require_https_link(directory, sources, packet, settings):
    settings.SAQ_NOTIFICATIONS_URL = "http://notifications:8000"
    settings.APP_BASE_URL = "http://oga.example/"
    with pytest.raises(ImproperlyConfigured):
        sources["vga"].post(DELIVERIES, packet("insecure"), format="json")


def test_worker_retries_and_marks_sent(directory, sources, packet, notifications):
    sources["vga"].post(DELIVERIES, packet("worker"), format="json")
    with mock.patch("apps.notifications.client.publish", side_effect=httpx.ConnectError("down")):
        row = deliver_one()
    assert (row.sent_at, row.failed, row.last_error, row.attempts) == (None, False, "transport_error", 1)
    assert deliver_one() is None  # следующая попытка — по расписанию
    OutgoingNotification.objects.update(next_attempt_at=timezone.now())
    with mock.patch("apps.notifications.client.publish", return_value=httpx.Response(201)):
        row = deliver_one()
    assert row.sent_at is not None and row.attempts == 2
    sources["vga"].post(DELIVERIES, {**packet("worker"), "document": {**packet("worker")["document"], "id": "d2"}},
                        format="json")
    with mock.patch("apps.notifications.client.publish", return_value=httpx.Response(400)):
        assert deliver_one().failed is True


def test_feed_proxy_uses_bound_bin_and_language(directory, login, notifications):
    owner = login("owner", AUDITOR)
    with mock.patch("apps.notifications.client.feed_request",
                    return_value=httpx.Response(200, json={"unread": 3})) as feed:
        response = owner.get("/api/notifications/count/?recipient_bin=000000000101", HTTP_X_LANGUAGE="kk")
    assert response.json() == {"unread": 3}
    args, kwargs = feed.call_args
    assert args == ("GET", "count/") and kwargs["recipient_bin"] == AUDITOR and kwargs["params"]["lang"] == "kk"
    with mock.patch("apps.notifications.client.feed_request", side_effect=httpx.ConnectError("down")):
        down = owner.get("/api/notifications/")
    assert down.status_code == 503 and down.json()["code"] == "notifications_unavailable"


def test_feed_off_without_service(directory, login):
    assert login("owner", AUDITOR).get("/api/notifications/count/").status_code == 503


def test_kazakh_messages_and_catalog(directory, sources, packet, login):
    doc = sources["prof"].post(DELIVERIES, packet("kk", AUDITOR, "notice"), format="json").json()
    owner = login("owner", AUDITOR)
    catalog = owner.get("/api/catalog", HTTP_ACCEPT_LANGUAGE="kk-KZ,kk;q=0.9").json()
    assert catalog["caseStatuses"]["closed"] == "Аяқталды"
    cabinet = owner.get("/api/cabinet", HTTP_X_LANGUAGE="kk").json()
    assert cabinet["cases"][0]["documents"][0]["title"] == "Профилактикалық бақылаудың басталғаны туралы хабарлама"
    missing = owner.get("/api/documents/00000000-0000-0000-0000-000000000000/pdf", HTTP_X_LANGUAGE="kk")
    assert missing.json() == {"error": "Жазба сіздің кабинетіңізде табылмады.", "code": "not_found"}
    assert owner.post(f"/api/documents/{doc['documentId']}/acknowledge").status_code == 200


@pytest.mark.django_db(transaction=True, databases=["default", "audit_log"])
def test_business_actions_are_audited(directory, sources, packet, login):
    doc = sources["vga"].post(DELIVERIES, packet("audit"), format="json").json()
    login("alice", STATE).post(f"/api/documents/{doc['documentId']}/acknowledge")
    actions = set(AuditEvent.objects.filter(kind="business").values_list("action", "actor_id"))
    assert ("cabinet.document.delivered", "service:saq-evga") in actions
    assert any(action == "cabinet.document.acknowledged" and actor for action, actor in actions)
    http = AuditEvent.objects.filter(kind="http", path="/api/documents/<uuid:pk>/acknowledge").first()
    assert http is not None and http.status_code == 200


def test_housekeeping_removes_expired_sessions(directory, login, settings):
    login("alice", STATE)
    fresh = login("bob", STATE)  # noqa: F841
    AuthSession.objects.filter(representative__subject="alice").update(
        created_at=timezone.now() - settings.API_SESSION_MAX_AGE - timedelta(minutes=1)
    )
    OidcAuthRequest.objects.create(state="old", code_verifier="v", nonce="n")
    OidcAuthRequest.objects.update(created_at=timezone.now() - timedelta(hours=1))
    call_command("housekeeping")
    assert list(AuthSession.objects.values_list("representative__subject", flat=True)) == ["bob"]
    assert not OidcAuthRequest.objects.exists()


def test_production_settings_require_saq_id(monkeypatch):
    for name in ("KEYCLOAK_ISSUER", "KEYCLOAK_CLIENT_SECRET", "KEYCLOAK_PUBLIC_URL", "KEYCLOAK_REDIRECT_URI"):
        monkeypatch.setenv(name, "")
    monkeypatch.setenv("MINIO_ACCESS_KEY", "a")
    monkeypatch.setenv("MINIO_SECRET_KEY", "b")
    monkeypatch.setenv("MINIO_ENDPOINT_URL", "http://minio:9000")
    for module in ("config.settings.production", "config.settings.base"):
        sys.modules.pop(module, None)
    with pytest.raises(ImproperlyConfigured, match="KEYCLOAK_ISSUER"):
        importlib.import_module("config.settings.production")
    sys.modules.pop("config.settings.production", None)
    sys.modules.pop("config.settings.base", None)
