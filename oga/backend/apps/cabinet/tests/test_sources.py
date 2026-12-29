"""Модули SAQ: ЭВГА, СВА, профконтроль, СУР и Возражения — виды документов, доступ по карточке и действия объекта."""
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.cabinet import catalog
from apps.cabinet.models import Reply
from apps.conftest import AUDITOR, QUASI, STATE
from apps.notifications.models import OutgoingNotification

pytestmark = pytest.mark.django_db

DELIVERIES = "/api/integration/v1/deliveries"


def send(client, body):
    return client.post(DELIVERIES, body, format="json")


def reply(client, document_id, request_id="r1", files=(), **fields):
    data = {"requestId": request_id, **fields}
    if files:
        data["files"] = list(files)
    return client.post(f"/api/documents/{document_id}/replies", data, format="multipart")


def review(source_client, reply_id, **body):
    return source_client.post(f"/api/integration/v1/replies/{reply_id}/review", body, format="json")


def test_every_module_delivers_its_own_kinds(directory, sources, packet, login):
    for source, kinds in [("vga", catalog.AUDIT_KINDS), ("objections", catalog.OBJECTION_KINDS)]:
        for kind in kinds:
            response = send(sources[source], packet(f"{source}-{kind}", STATE, kind))
            assert response.status_code == 201, (source, kind, response.json())
    # Вид чужого модуля не принимается
    assert send(sources["vga"], packet("vga-notice", STATE, "notice")).status_code == 400
    assert send(sources["objections"], packet("obj-notice", STATE, "notice")).status_code == 400
    cases = login("alice", STATE).get("/api/cabinet").json()["cases"]
    assert {c["source"] for c in cases} == {"vga", "objections"}


def test_sector_rules_per_module(directory, sources, packet):
    # Возражения работают с любым объектом, ЭВГА/СВА — с гос- и квазигоссектором, профконтроль — с частным
    assert send(sources["objections"], packet("obj-private", AUDITOR, "request")).status_code == 201
    assert send(sources["objections"], packet("obj-quasi", QUASI, "request")).status_code == 201
    assert send(sources["vga"], packet("vga-private", AUDITOR, "report")).json()["code"] == "direction_mismatch"
    assert send(sources["prof"], packet("prof-state", STATE, "notice")).json()["code"] == "direction_mismatch"


def test_other_kind_needs_title_from_source(directory, sources, packet, login):
    assert send(sources["vga"], packet("other", STATE, "other")).json()["code"] == "bad_document"
    assert send(sources["vga"], packet("titled", STATE, "report", title="Отчёт")).json()["code"] == "bad_document"
    body = packet("other", STATE, "other", title="Иск о возмещении ущерба", titleKk="Залалды өтеу туралы талап-арыз")
    assert send(sources["vga"], body).status_code == 201
    owner = login("alice", STATE)
    assert owner.get("/api/cabinet").json()["cases"][0]["documents"][0]["title"] == "Иск о возмещении ущерба"
    kk = owner.get("/api/cabinet", HTTP_X_LANGUAGE="kk").json()["cases"][0]["documents"][0]["title"]
    assert kk == "Залалды өтеу туралы талап-арыз"


def test_action_is_validated(directory, sources, packet):
    for action in [{"type": "sign"}, {"type": "decision", "options": ["approve"]}, {"type": "reply", "deadline": "x"},
                   {"type": "points"}, "reply"]:
        response = send(sources["vga"], packet("bad-action", STATE, "request", action=action))
        assert response.status_code == 400, action


def test_evga_requirement_reply_with_rounds(directory, sources, packet, login):
    action = {"type": "reply", "deadline": "2026-12-01", "allowRefusal": True}
    body = packet("evga-req", STATE, "request", action=action)
    doc = send(sources["vga"], body).json()["documentId"]
    alice = login("alice", STATE, "Алина Сеитова")
    document = alice.get("/api/cabinet").json()["cases"][0]["documents"][0]
    assert document["action"] == {"type": "reply", "deadline": "2026-12-01", "options": [], "allowRefusal": True,
                                  "pending": True, "closed": False}
    assert reply(alice, doc, text="  ").json()["code"] == "reply_text_required"
    assert reply(alice, doc, decision="sign", text="т").json()["code"] == "decision_invalid"
    files = [SimpleUploadedFile("сведения.xlsx", b"data")]
    first = reply(alice, doc, files=files, text="Сведения представлены").json()["id"]
    # Пока ответ не рассмотрен, второй ответ не принимается
    assert reply(alice, doc, "r2", text="Ещё").json()["code"] == "reply_exists"

    assert review(sources["sva"], first, status="returned", reason="x").status_code == 404
    assert review(sources["vga"], first, status="returned").json()["code"] == "review_invalid"
    returned = review(sources["vga"], first, status="returned", reason="Нет расшифровки по счетам").json()
    assert (returned["status"], returned["reviewReason"]) == ("returned", "Нет расшифровки по счетам")
    assert review(sources["vga"], first, status="returned", reason="Нет расшифровки по счетам").status_code == 200
    assert review(sources["vga"], first, status="accepted").json()["code"] == "review_conflict"

    document = alice.get("/api/cabinet").json()["cases"][0]["documents"][0]
    assert document["action"]["pending"] is True and document["replies"][0]["status"] == "returned"
    second = reply(alice, doc, "r2", decision="refusal", text="Сведения отсутствуют у объекта").json()["id"]
    assert review(sources["vga"], second, status="accepted").json()["status"] == "accepted"
    document = alice.get("/api/cabinet").json()["cases"][0]["documents"][0]
    assert document["action"]["pending"] is False
    assert [(r["decision"], r["status"]) for r in document["replies"]] == [("answer", "returned"),
                                                                          ("refusal", "accepted")]
    events = [e for e in sources["vga"].get("/api/integration/v1/events").json() if e["type"] == "reply"]
    assert [(e["replyType"], e["decision"]) for e in events] == [("reply", "answer"), ("reply", "refusal")]


def test_refusal_only_when_source_allows(directory, sources, packet, login):
    doc = send(sources["objections"], packet("obj-req", STATE, "request", action={"type": "reply"})).json()
    response = reply(login("alice", STATE), doc["documentId"], decision="refusal", text="Нет")
    assert response.json()["code"] == "decision_invalid"


def test_report_decision_sign_with_objections(directory, sources, packet, login):
    action = {"type": "decision", "options": ["sign", "sign-with-objections", "refuse"], "deadline": "2026-12-05"}
    doc = send(sources["vga"], packet("evga-report", STATE, "report", action=action)).json()["documentId"]
    alice = login("alice", STATE)
    assert reply(alice, doc, decision="approve").json()["code"] == "decision_invalid"
    assert reply(alice, doc, decision="sign-with-objections").json()["code"] == "reply_text_required"
    objection = [SimpleUploadedFile("возражение.pdf", b"%PDF-1.4 objection")]
    sent = reply(alice, doc, decision="sign-with-objections", text="Не согласны с п. 3", files=objection)
    reply_id = sent.json()["id"]
    saved = Reply.objects.get(pk=reply_id)
    assert (saved.type, saved.decision, saved.attachments.count()) == ("decision", "sign-with-objections", 1)
    event = [e for e in sources["vga"].get("/api/integration/v1/events").json() if e["type"] == "reply"][0]
    assert (event["replyType"], event["decision"], event["text"]) == ("decision", "sign-with-objections",
                                                                      "Не согласны с п. 3")


def test_sign_without_text_and_limited_options(directory, sources, packet, login):
    action = {"type": "decision", "options": ["sign", "refuse"]}
    doc = send(sources["sva"], packet("sva-report", STATE, "report", action=action)).json()["documentId"]
    alice = login("alice", STATE)
    assert reply(alice, doc, decision="sign-with-objections", text="т").json()["code"] == "decision_invalid"
    assert reply(alice, doc, decision="sign").status_code == 200


def test_evga_prescription_points(directory, sources, packet, login):
    points = [{"id": "1", "text": "Возместить", "deadline": "2026-12-01"}]
    doc = send(sources["vga"], packet("evga-presc", STATE, "prescription", points=points)).json()["documentId"]
    alice = login("alice", STATE)
    files = [SimpleUploadedFile("платёжка.pdf", b"%PDF-1.4 pay")]
    reply_id = reply(alice, doc, files=files, pointId="1", text="Возмещено", completed="2025-01-01").json()["id"]
    assert review(sources["vga"], reply_id, status="accepted").status_code == 200
    document = alice.get("/api/cabinet").json()["cases"][0]["documents"][0]
    assert document["action"]["pending"] is False


def test_action_change_requires_new_version(directory, sources, packet):
    body = packet("evga-req2", STATE, "request", action={"type": "reply"})
    assert send(sources["vga"], body).status_code == 201
    changed = packet("evga-req2", STATE, "request", action={"type": "reply", "deadline": "2026-12-01"})
    assert send(sources["vga"], changed).json()["code"] == "new_version_required"


def test_return_notifies_object(directory, sources, packet, login, settings):
    settings.SAQ_NOTIFICATIONS_URL = "http://notifications:8000"
    settings.APP_BASE_URL = "https://oga.example/"
    body = packet("notify-req", STATE, "request", action={"type": "reply", "deadline": "2026-12-01"})
    doc = send(sources["vga"], body).json()
    received = OutgoingNotification.objects.get().payload
    assert received["category"] == "execution" and "Срок ответа — 01.12.2026" in received["message"]["ru"]
    reply_id = reply(login("alice", STATE), doc["documentId"], text="Ответ").json()["id"]
    review(sources["vga"], reply_id, status="returned", reason="Приложите расшифровку.")
    returned = OutgoingNotification.objects.get(payload__event_type="oga.reply.returned").payload
    assert returned["category"] == "revision" and "Приложите расшифровку." in returned["message"]["ru"]
    assert returned["target_url"].endswith(f"?document={doc['documentId']}")


def test_catalog_lists_all_modules(directory, login):
    catalog_json = login("alice", STATE).get("/api/catalog", HTTP_X_LANGUAGE="kk").json()
    assert set(catalog_json["directions"]) == {"vga", "sva", "prof", "objections"}
    assert catalog_json["kinds"]["prof"]["notice"].startswith("Профилактикалық")
    assert catalog_json["decisions"]["sign-with-objections"] == "Қарсылықпен қол қою"


RECEIPTS = "/api/integration/v1/receipts"


def receipt_body(case_id, **fields):
    return {"recipient": STATE, "caseId": case_id, "documentId": "doc-1", "version": 1,
            "actor": "Нарочное ознакомление 02.12.2026, отметку внёс проверяющий", "at": "2026-12-02T05:00:00Z",
            **fields}


def test_module_acknowledgement_marks_the_version_without_an_event(directory, sources, packet, login):
    """Ознакомление, зафиксированное в модуле (нарочно): документ не ждёт отметки объекта, источнику события нет"""
    body = packet("evga-ack", STATE, "instruction")
    body["document"]["id"] = "doc-1"
    assert send(sources["vga"], body).status_code == 201
    response = sources["vga"].post(RECEIPTS, receipt_body("evga-ack"), format="json")
    assert response.status_code == 201
    assert response.json()["actor"].startswith("Нарочное ознакомление")
    assert sources["vga"].post(RECEIPTS, receipt_body("evga-ack", actor="Другое"), format="json").status_code == 200

    document = login("alice", STATE).get("/api/cabinet").json()["cases"][0]["documents"][0]
    assert document["receipt"]["actor"].startswith("Нарочное ознакомление")
    assert [e["type"] for e in sources["vga"].get("/api/integration/v1/events?after=0").json()] == []


def test_module_acknowledgement_keeps_the_object_receipt_and_checks_ownership(directory, sources, packet, login):
    body = packet("evga-ack2", STATE, "instruction")
    body["document"]["id"] = "doc-1"
    document_id = send(sources["vga"], body).json()["documentId"]
    alice = login("alice", STATE, "Алина Сеитова")
    assert alice.post(f"/api/documents/{document_id}/acknowledge").status_code == 200
    response = sources["vga"].post(RECEIPTS, receipt_body("evga-ack2"), format="json")
    assert response.status_code == 200 and response.json()["actor"] == "Алина Сеитова"
    # Чужой модуль, неизвестная версия, неполное тело
    assert sources["prof"].post(RECEIPTS, receipt_body("evga-ack2"), format="json").status_code == 404
    assert sources["vga"].post(RECEIPTS, receipt_body("evga-ack2", version=2), format="json").status_code == 404
    assert sources["vga"].post(RECEIPTS, receipt_body("evga-ack2", at="вчера"), format="json").status_code == 400
