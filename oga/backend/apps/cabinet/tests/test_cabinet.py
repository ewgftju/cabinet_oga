import base64
from datetime import timedelta

import pytest
from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import AuthSession
from apps.cabinet.services import local_today
from apps.conftest import AUDITOR, QUASI, STATE, raw

pytestmark = pytest.mark.django_db

DELIVERIES = "/api/integration/v1/deliveries"


def deliver(client, body) -> dict:
    response = client.post(DELIVERIES, body, format="json")
    assert response.status_code in (200, 201), response.json()
    return response.json()


def test_acknowledgement_once_per_version_with_first_representative(directory, sources, packet, login):
    doc = deliver(sources["vga"], packet("ack"))
    alice, colleague = login("alice", STATE, "Алина Сеитова"), login("colleague", STATE, "Ерлан Ахметов")
    path = f"/api/documents/{doc['documentId']}/acknowledge"
    # Открытие и скачивание PDF отметку не создают
    alice.get(f"/api/documents/{doc['documentId']}/pdf")
    assert alice.get("/api/cabinet").json()["cases"][0]["documents"][0]["receipt"] is None
    receipts = [alice.post(path).json(), colleague.post(path).json(), alice.post(path).json()]
    assert receipts[0] == receipts[1] == receipts[2]
    assert receipts[0]["actor"] == "Алина Сеитова"
    assert colleague.get("/api/cabinet").json()["cases"][0]["documents"][0]["receipt"] == receipts[0]
    feed = sources["vga"].get("/api/integration/v1/events").json()
    assert [(e["type"], e["caseId"], e["documentId"], e["version"], e["actor"]) for e in feed] == [
        ("opened", "ack", "doc-01", 1, "Алина Сеитова"), ("acknowledged", "ack", "doc-01", 1, "Алина Сеитова")
    ]
    assert feed[0]["recipient"] == STATE and feed[0]["actorId"] == "alice"
    assert sources["vga"].get(f"/api/integration/v1/events?after={feed[-1]['seq']}").json() == []
    assert sources["sva"].get("/api/integration/v1/events").json() == []
    assert sources["vga"].get("/api/integration/v1/events?after=-1").status_code == 400


def test_every_opening_is_logged_for_the_source(directory, sources, packet, login):
    """Журнал открытий: на случай «не открывал» — каждое открытие отдельным событием, отметки оно не создаёт"""
    doc = deliver(sources["vga"], packet("open"))
    alice, colleague = login("alice", STATE, "Алина Сеитова"), login("colleague", STATE, "Ерлан Ахметов")
    path = f"/api/documents/{doc['documentId']}/pdf"
    for client, query in ((alice, ""), (alice, "?download"), (colleague, "")):
        assert client.get(path + query).status_code == 200
    assert login("stranger", QUASI).get(path).status_code == 404
    feed = sources["vga"].get("/api/integration/v1/events").json()
    assert [(e["type"], e["caseId"], e["documentId"], e["actor"], e["actorId"]) for e in feed] == [
        ("opened", "open", "doc-01", "Алина Сеитова", "alice"),
        ("opened", "open", "doc-01", "Алина Сеитова", "alice"),
        ("opened", "open", "doc-01", "Ерлан Ахметов", "colleague"),
    ]
    assert len({e["openingId"] for e in feed}) == 3 and all(e["at"].endswith("Z") for e in feed)
    assert alice.get("/api/cabinet").json()["cases"][0]["documents"][0]["receipt"] is None

def test_appointment_checklist_and_article_155_have_separate_receipts(directory, sources, packet, login):
    ids = [
        deliver(sources["prof"], {**packet("prof-set", AUDITOR, kind), "document": {
            **packet("prof-set", AUDITOR, kind)["document"], "id": f"d-{kind}"}})["documentId"]
        for kind in ("appointment-act", "checklist", "article-155")
    ]
    owner = login("owner", AUDITOR)
    owner.post(f"/api/documents/{ids[0]}/acknowledge")
    documents = owner.get("/api/cabinet").json()["cases"][0]["documents"]
    assert {d["kind"]: d["receipt"] is not None for d in documents} == {
        "appointment-act": True, "checklist": False, "article-155": False,
    }


def _prescription(sources, packet, points):
    # Ответ с мерами и датой исполнения остаётся у ЭВГА и СВА; профконтроль принимает запросы по пунктам
    body = packet("vga-case", STATE, "prescription", points=points)
    return deliver(sources["vga"], body)["documentId"]


def _reply(client, document_id, pdf, **fields):
    data = {
        "requestId": "unique-reply",
        "pointId": "a",
        "text": "Документы представлены",
        "completed": "2025-01-01",
        "files": [SimpleUploadedFile("подтверждение.pdf", raw(pdf))],
        **fields,
    }
    return client.post(f"/api/documents/{document_id}/replies", data, format="multipart")


def test_execution_response_per_point_with_retry_and_supplement(directory, sources, packet, login, pdf):
    points = [
        {"id": "a", "text": "Представить документы", "deadline": "2026-11-20"},
        {"id": "b", "text": "Утвердить регламент", "deadline": "2026-12-01"},
    ]
    doc = _prescription(sources, packet, points)
    owner = login("owner", STATE, "Айдана Жакупова")
    assert _reply(owner, doc, pdf, pointId="other").status_code == 400
    future = (local_today() + timedelta(days=1)).isoformat()
    assert _reply(owner, doc, pdf, completed=future).json()["error"].startswith("Укажите дату исполнения")
    assert _reply(owner, doc, pdf, completed=local_today().isoformat(), requestId="today").status_code == 200
    assert _reply(owner, doc, pdf, text="   ").json()["error"] == "Укажите принятые меры."
    assert _reply(owner, doc, pdf, text="x" * 8001).status_code == 400
    assert _reply(owner, doc, pdf, files=[SimpleUploadedFile("empty.txt", b"")]).json()["error"] == (
        "Выберите непустой файл размером до 8 МБ."
    )
    assert _reply(owner, doc, pdf, files=[]).json()["code"] == "file_required"
    big = SimpleUploadedFile("big.bin", b"0" * (8 * 1024 * 1024 + 1))
    assert _reply(owner, doc, pdf, files=[big]).status_code == 400
    many = [SimpleUploadedFile(f"f{n}.txt", b"x") for n in range(11)]
    assert _reply(owner, doc, pdf, files=many).json()["code"] == "files_invalid"

    two = [SimpleUploadedFile("подтверждение.pdf", raw(pdf)), SimpleUploadedFile("приказ.txt", "приказ".encode())]
    first = _reply(owner, doc, pdf, files=two)
    assert first.status_code == 200
    reply_id = first.json()["id"]
    # Повтор после сбоя возвращает ту же запись; другое содержание под тем же requestId — конфликт
    again = [SimpleUploadedFile("подтверждение.pdf", raw(pdf)), SimpleUploadedFile("приказ.txt", "приказ".encode())]
    assert _reply(owner, doc, pdf, files=again).json()["id"] == reply_id
    assert _reply(owner, doc, pdf, text="Другое").status_code == 409
    supplement = _reply(owner, doc, pdf, requestId="supplement", text="Дополнение").json()["id"]
    assert supplement != reply_id

    document = owner.get("/api/cabinet").json()["cases"][0]["documents"][0]
    replies = document["replies"]
    assert [r["pointId"] for r in replies] == ["a", "a", "a"]
    assert replies[1]["actor"] == "Айдана Жакупова" and replies[1]["status"] == "submitted"
    assert [a["filename"] for a in replies[1]["attachments"]] == ["подтверждение.pdf", "приказ.txt"]
    assert document["action"] == {"type": "points", "deadline": None, "options": [], "allowRefusal": False,
                                  "pending": True, "closed": False}

    feed = sources["vga"].get("/api/integration/v1/events").json()
    event = next(e for e in feed if e.get("replyId") == reply_id)
    assert (event["type"], event["replyType"], event["pointId"], event["completed"], event["documentId"]) == (
        "reply", "points", "a", "2025-01-01", "doc-01"
    )
    assert len([e for e in feed if e.get("replyId") == reply_id]) == 1
    attachment_id = event["attachments"][0]["id"]

    bob = login("bob", QUASI)
    assert bob.get(f"/api/attachments/{attachment_id}").status_code == 404
    own = owner.get(f"/api/attachments/{attachment_id}")
    assert b"".join(own.streaming_content) == raw(pdf)
    assert sources["prof"].get(f"/api/integration/v1/attachments/{attachment_id}").status_code == 404
    contents = sources["vga"].get(f"/api/integration/v1/attachments/{attachment_id}")
    assert contents.status_code == 200
    assert base64.b64encode(b"".join(contents.streaming_content)).decode() == pdf


def test_familiarization_documents_take_no_replies(directory, sources, packet, login, pdf):
    audit = deliver(sources["vga"], packet("vga-instruction", STATE, "instruction"))
    response = _reply(login("alice", STATE), audit["documentId"], pdf)
    assert (response.status_code, response.json()["code"]) == (400, "no_action")
    points = [{"id": "a", "text": "т", "deadline": "2026-01-01"}]
    mixed = packet("vga-mixed", STATE, "request", points=points, action={"type": "reply"})
    assert sources["vga"].post(DELIVERIES, mixed, format="json").json()["code"] == "points_not_allowed"


def test_session_boundaries(directory, sources, packet, login):
    doc = deliver(sources["vga"], packet("bounds"))
    anonymous = APIClient()
    unauthorized = anonymous.get("/api/cabinet")
    assert unauthorized.status_code == 401
    assert unauthorized.json()["error"] == "Для доступа войдите в Кабинет ОГА через SAQ."
    forged = APIClient()
    forged.cookies[settings.API_SESSION_COOKIE_NAME] = "forged"
    assert forged.get("/api/cabinet").status_code == 401

    alice = login("alice", STATE)
    path = f"/api/documents/{doc['documentId']}/acknowledge"
    cross = alice.post(path, HTTP_ORIGIN="https://other.example")
    assert cross.status_code == 403
    assert alice.post(path, HTTP_SEC_FETCH_SITE="cross-site").status_code == 403
    assert alice.post(path, HTTP_ORIGIN="http://testserver").status_code == 200
    assert alice.get("/api/documents/00000000-0000-0000-0000-000000000000/pdf").json()["error"] == (
        "Запись не найдена в вашем кабинете."
    )
    # Сервисный токен модуля не открывает кабинет представителя
    assert sources["vga"].get("/api/cabinet").status_code in (401, 403)

    AuthSession.objects.update(created_at=timezone.now() - settings.API_SESSION_MAX_AGE - timedelta(minutes=1))
    assert alice.get("/api/cabinet").status_code == 401


def test_profile_card_and_catalog(directory, login):
    alice = login("alice", STATE, "Алина Сеитова")
    me = alice.get("/api/auth/me").json()["profile"]
    assert me == {
        "id": STATE, "idType": "bin", "sector": "state", "category": None,
        "name": "ГУ «Управление городской инфраструктуры»", "region": "г. Астана",
        "directions": ["vga", "sva", "objections"], "actor": "Алина Сеитова",
    }
    assert login("owner", AUDITOR).get("/api/auth/me").json()["profile"]["directions"] == [
        "prof", "objections"
    ]
    catalog = alice.get("/api/catalog").json()
    assert catalog["caseStatuses"] == {"active": "В работе", "execution": "На исполнении", "closed": "Завершена"}
    assert alice.get("/api/cabinet").json() == {"profile": me, "cases": []}


def test_module_finds_object_card_by_bin(directory, sources):
    found = sources["vga"].get(f"/api/integration/v1/objects/{STATE}")
    assert found.status_code == 200 and found.json()["id"] == STATE and found.json()["name"]
    missing = sources["vga"].get("/api/integration/v1/objects/999999999999")
    assert (missing.status_code, missing.json()["code"]) == (404, "unknown_recipient")
    assert APIClient().get(f"/api/integration/v1/objects/{STATE}").status_code == 401
