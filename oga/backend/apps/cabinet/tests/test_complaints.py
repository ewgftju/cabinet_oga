"""Жалобы на акт и предписание профконтроля, документы комиссии и запросы по пунктам предписания."""
import json
import uuid
from datetime import UTC, date, datetime

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.cabinet import complaints, objections, services, workdays
from apps.cabinet.models import Complaint, Document
from apps.conftest import AUDITOR, STATE

# The addresses, people, case labels and files in this suite are artificial placeholders.
OTHER_ORG = STATE

pytestmark = pytest.mark.django_db

APPEAL_ACT = {
    "knownOn": "2026-08-31", "signedOn": "2026-08-28",
    "subject": {"id": AUDITOR, "name": 'TEST-ORGANIZATION', "location": 'TEST-LOCATION'},
    "violations": [{"id": "v-1", "number": "1", "title": 'DEMO-3', "detail": 'DEMO-4', "code": 'DEMO-5'}],
}
POINTS = [{"id": "p-1", "text": 'DEMO-6', "deadline": "2027-01-13"},
          {"id": "p-2", "text": 'DEMO-7', "deadline": "2027-01-13"}]


@pytest.fixture
def today(monkeypatch):
    def set_day(value: str):
        day = date.fromisoformat(value)
        monkeypatch.setattr(complaints, "_today", lambda: day)
        monkeypatch.setattr(services, "local_today", lambda: day)

    set_day("2026-12-10")
    return set_day


@pytest.fixture
def accepted(monkeypatch):
    """«Возражения» принимают жалобу: запоминаем пакеты и отвечаем реквизитами карточки."""
    packets = []

    def submit(packet, **_):
        packets.append(packet)
        return {"id": "appeal-" + packet["external_id"][:8], "number": 'DEMO-8',
                "registered_on": date(2026, 12, 10), "due_on": date(2027, 1, 12)}

    monkeypatch.setattr(objections, "submit", submit)
    return packets


def deliver(sources, packet, kind, doc_id, **document):
    body = packet("pk-1", AUDITOR, kind, id=doc_id, **document)
    response = sources["prof"].post("/api/integration/v1/deliveries", body, format="json")
    assert response.status_code in (200, 201), response.json()
    return response.json()["documentId"]


def act(sources, packet, appeal=APPEAL_ACT):
    return deliver(sources, packet, "result-act", "act-1", number="AR-1", issuedOn="2026-08-28", appeal=appeal)


def form(complaint_id, grounds, revision=0, **fields):
    return {"id": complaint_id, "revision": revision, "lang": "ru", "postalAddress": 'POSTAL-PLACEHOLDER',
            "leader": 'TEST-LEADER', "leaderPosition": 'TEST-POSITION', "other": "", "grounds": grounds, **fields}


def post(client, document_id, payload, action="draft", **files):
    return client.post(f"/api/documents/{document_id}/complaint",
                       {"action": action, "payload": json.dumps(payload), **files}, format="multipart")


def upload(name, body=b"data"):
    return SimpleUploadedFile(name, body, content_type="application/octet-stream")


def test_deadline_is_six_months_with_month_end(sources, packet, login, today):
    document_id = act(sources, packet)
    client = login("rep", AUDITOR)
    today("2027-02-28")
    info = client.get("/api/cabinet").json()["cases"][0]["documents"][0]["complaint"]
    assert info["deadline"] == "2027-02-28" and info["available"] is True
    assert [p["kind"] for p in info["points"]].count("act-point") == 9
    assert info["points"][-1] == {"id": "violation:v-1", "kind": "violation", "number": "1",
                                  "title": 'DEMO-3', "detail": 'DEMO-4', "code": 'DEMO-5'}
    today("2027-03-01")
    assert client.get("/api/cabinet").json()["cases"][0]["documents"][0]["complaint"]["available"] is False
    ground = {"id": str(uuid.uuid4()), "pointId": "act:6", "circumstances": 'DEMO-12', "keep": []}
    response = post(client, document_id, form(str(uuid.uuid4()), [ground]))
    assert response.status_code == 409 and response.json()["code"] == "complaint_deadline"
    assert workdays.add_months(date(2026, 8, 31), 6) == date(2027, 2, 28)


def test_no_known_date_no_complaint(sources, packet, login, today):
    document_id = act(sources, packet, appeal={**APPEAL_ACT, "knownOn": None})
    client = login("rep", AUDITOR)
    info = client.get("/api/cabinet").json()["cases"][0]["documents"][0]["complaint"]
    assert info["deadline"] is None and info["available"] is False
    # Ознакомление в кабинете даёт дату расчёта
    client.post(f"/api/documents/{document_id}/acknowledge")
    assert client.get("/api/cabinet").json()["cases"][0]["documents"][0]["complaint"]["available"] is True


def test_appeal_details_added_later(sources, packet, login, today):
    deliver(sources, packet, "prescription", "pr-1", number="PR-1", points=POINTS)
    body = {"recipient": AUDITOR, "caseId": "pk-1", "documentId": "pr-1", "version": 1, "issuedOn": "2026-12-05",
            "appeal": {"knownOn": "2026-12-06", "relatedAct": {"number": "AR-1", "issuedOn": "2026-08-28"},
                       "points": [{"id": "p-1", "number": "1", "title": 'DEMO-13', "detail": 'DEMO-14'}]}}
    assert sources["prof"].post("/api/integration/v1/documents/appeal", body, format="json").status_code == 200
    missing = {**body, "version": 7}
    assert sources["prof"].post("/api/integration/v1/documents/appeal", missing, format="json").status_code == 404
    document = login("rep", AUDITOR).get("/api/cabinet").json()["cases"][0]["documents"][0]
    assert document["issuedOn"] == "2026-12-05"
    assert document["complaint"]["deadline"] == "2027-06-06"
    assert document["complaint"]["relatedAct"] == {"number": "AR-1", "issuedOn": "2026-08-28"}
    assert [p["id"] for p in document["complaint"]["points"]] == ["prescription:p-1", "prescription:p-2"]
    assert document["complaint"]["points"][0]["title"] == 'DEMO-13'


def test_draft_keeps_fields_points_and_files(sources, packet, login, today, accepted):
    document_id = act(sources, packet)
    client = login("rep", AUDITOR)
    complaint_id, first, second = (str(uuid.uuid4()) for _ in range(3))
    grounds = [{"id": first, "pointId": "act:6", "circumstances": 'DEMO-15', "keep": []},
               {"id": second, "pointId": "", "circumstances": "", "keep": []}]
    response = post(client, document_id, form(complaint_id, grounds, lang="kk", leader=""),
                    **{f"files:{first}": [upload("a.pdf"), upload("b.pdf")]})
    assert response.status_code == 200, response.json()
    draft = response.json()["draft"]
    assert draft["revision"] == 1 and draft["lang"] == "kk" and draft["leader"] == ""
    assert [f["filename"] for f in draft["grounds"][0]["files"]] == ["a.pdf", "b.pdf"]
    assert accepted == []  # в «Возражениях» карточка появляется только после подписания
    # Вторая вкладка с прежней редакцией не затирает черновик
    assert post(client, document_id, form(complaint_id, grounds)).json()["code"] == "draft_conflict"
    kept = draft["grounds"][0]["files"][0]["id"]
    grounds[0]["keep"] = [kept]
    grounds[1] = {"id": second, "pointId": "violation:v-1", "circumstances": 'DEMO-16', "keep": []}
    saved = post(client, document_id, form(complaint_id, grounds, revision=1),
                 **{f"files:{second}": [upload("c.pdf")]}).json()["draft"]
    assert [[f["filename"] for f in g["files"]] for g in saved["grounds"]] == [["a.pdf"], ["c.pdf"]]
    listed = client.get("/api/complaints").json()
    assert listed["submitted"] == [] and listed["drafts"][0]["id"] == complaint_id
    assert client.get(f"/api/complaints/files/{kept}").status_code == 200
    assert login("other", OTHER_ORG).get(f"/api/complaints/files/{kept}").status_code == 404


def test_submit_sends_signed_package(sources, packet, login, today, accepted):
    document_id = act(sources, packet)
    client = login("rep", AUDITOR, 'TEST-ACTOR')
    complaint_id, first, second = (str(uuid.uuid4()) for _ in range(3))
    grounds = [{"id": first, "pointId": "act:6", "circumstances": 'DEMO-18', "keep": []},
               {"id": second, "pointId": "violation:v-1", "circumstances": 'DEMO-19', "keep": []}]
    files = {f"files:{first}": [upload('DEMO-20.pdf', b"one")], f"files:{second}": [upload('DEMO-21.pdf', b"two")]}
    # Без обязательных данных подписание не проходит, форма остаётся черновиком
    bad = post(client, document_id, form(complaint_id, grounds, postalAddress=""), "submit")
    assert bad.status_code == 400 and bad.json()["code"] == "complaint_address"
    assert not Complaint.objects.exists()
    # Доказательства обязательны по каждому пункту
    partial = post(client, document_id, form(complaint_id, grounds), "submit",
                   **{f"files:{first}": [upload('DEMO-20.pdf', b"one")]})
    assert partial.status_code == 400 and partial.json()["code"] == "complaint_evidence"
    assert not Complaint.objects.exists()
    response = post(client, document_id, form(complaint_id, grounds), "submit", **files)
    assert response.status_code == 200, response.json()
    complaint = response.json()["complaint"]
    assert complaint["number"] == 'DEMO-8' and complaint["status"] == "reviewing"
    assert complaint["registeredOn"] == "2026-12-10" and complaint["dueOn"] == "2027-01-12"
    assert complaint["signature"]["actor"] == 'TEST-ACTOR'
    assert [g["attachments"][0]["filename"] for g in complaint["grounds"]] == ['DEMO-20.pdf', 'DEMO-21.pdf']
    sent = accepted[0]
    assert sent["external_id"] == complaint_id
    assert sent["appeal"]["subkind"] == "preventive_control_act"
    assert sent["appeal"]["applicant_is_audit_object"] is True
    assert sent["appeal"]["audit_object_bin"] == AUDITOR and sent["appeal"]["location"] == 'TEST-LOCATION'
    assert sent["appeal"]["notice_number"] == "AR-1" and sent["appeal"]["related_document_date"] == "2026-08-28"
    assert [p["number"] for p in sent["points"]] == ["6", "6.1"]
    assert [[f["name"] for f in p["files"]] for p in sent["points"]] == [['DEMO-20.pdf'], ['DEMO-21.pdf']]
    assert [f["name"] for f in sent["requirement_files"]][0] == 'Жалоба.pdf'
    # Повтор того же пакета возвращает уже поданную жалобу и вторую карточку не создаёт
    again = post(client, document_id, form(complaint_id, grounds), "submit")
    assert again.json()["complaint"]["id"] == complaint_id and len(accepted) == 1
    assert post(client, document_id, form(complaint_id, grounds)).json()["code"] == "already_submitted"
    listed = client.get("/api/complaints").json()
    assert listed["drafts"] == [] and listed["submitted"][0]["target"]["documentId"] == document_id
    original = client.get(f"/api/complaints/{complaint_id}/original")
    assert original.status_code == 200 and b"".join(original.streaming_content).startswith(b"%PDF-")


def test_other_subject_is_audit_object(sources, packet, login, today, accepted):
    other = {**APPEAL_ACT, "subject": {"id": OTHER_ORG, "name": 'TEST-ORGANIZATION-2', "location": 'TEST-LOCATION-2'}}
    document_id = act(sources, packet, appeal=other)
    ground = {"id": str(uuid.uuid4()), "pointId": "act:1", "circumstances": 'DEMO-25', "keep": []}
    post(login("rep", AUDITOR), document_id, form(str(uuid.uuid4()), [ground]), "submit",
         **{f"files:{ground['id']}": [upload("a.pdf")]})
    appeal = accepted[0]["appeal"]
    assert appeal["applicant_is_audit_object"] is False
    assert (appeal["audit_object_bin"], appeal["audit_object_name"]) == (OTHER_ORG, 'TEST-ORGANIZATION-2')


def test_failed_delivery_leaves_no_submitted_complaint(sources, packet, login, today, settings):
    settings.OBJECTIONS_API_URL = ""
    document_id = act(sources, packet)
    ground = {"id": str(uuid.uuid4()), "pointId": "act:1", "circumstances": 'DEMO-25', "keep": []}
    response = post(login("rep", AUDITOR), document_id, form(str(uuid.uuid4()), [ground]), "submit",
                    **{f"files:{ground['id']}": [upload("a.pdf")]})
    assert response.status_code == 503 and response.json()["code"] == "complaint_delivery"
    assert not Complaint.objects.exists()


def review_packet(packet, case_id, kind, doc_id, **document):
    return packet(case_id, AUDITOR, kind, id=doc_id, **document)


def test_review_documents_replies_and_final_answer(sources, packet, login, today, accepted):
    document_id = act(sources, packet)
    client = login("rep", AUDITOR)
    ground = {"id": str(uuid.uuid4()), "pointId": "act:1", "circumstances": 'DEMO-25', "keep": []}
    complaint = post(client, document_id, form(str(uuid.uuid4()), [ground]), "submit",
                     **{f"files:{ground['id']}": [upload("a.pdf")]}).json()["complaint"]
    case_id = accepted[0]["external_id"][:8]
    case_id = "appeal-" + case_id
    send = lambda kind, doc_id, **document: sources["objections"].post(  # noqa: E731
        "/api/integration/v1/deliveries", review_packet(packet, case_id, kind, doc_id, **document), format="json")
    request = send("commission-request", "request:1", text='DEMO-26',
                   action={"type": "reply", "deadline": "2026-12-20"}).json()["documentId"]
    draft = send("draft-decision", "decision_project:1", action={"type": "reply"}).json()["documentId"]
    Document.objects.filter(pk=draft).update(received_at=datetime(2026, 12, 10, 6, 0, tzinfo=UTC))
    state = client.get("/api/complaints").json()["submitted"][0]
    cabinet = client.get("/api/cabinet").json()
    review = next(c for c in cabinet["cases"] if c["id"] == state["reviewCaseId"])
    assert review["complaintId"] == complaint["id"]
    by_kind = {d["kind"]: d for d in review["documents"]}
    assert by_kind["commission-request"]["body"] == 'DEMO-26'
    # Проект получен в четверг 10.12.2026: два рабочих дня с даты получения — четверг и пятница
    assert by_kind["draft-decision"]["action"]["deadline"] == "2026-12-11"
    # К запросу комиссия досылает приложения: объект видит их у документа и скачивает
    file = {"recipient": review_packet(packet, case_id, "commission-request", "request:1")["recipient"],
            "caseId": case_id, "documentId": "request:1", "version": 1, "id": "att-7", "filename": 'DEMO-27.docx',
            "contentBase64": "REVNTy1BVFRBQ0hNRU5U"}
    attach = lambda body: sources["objections"].post(  # noqa: E731
        "/api/integration/v1/documents/attachments", body, format="json")
    first = attach(file)
    assert first.status_code == 201 and attach(file).status_code == 200  # повтор — та же запись
    assert attach({**file, "contentBase64": "VEVTVA=="}).json()["code"] == "attachment_conflict"
    assert attach({**file, "documentId": "request:404"}).status_code == 404
    listed = next(d for c in client.get("/api/cabinet").json()["cases"] for d in c["documents"]
                  if d["id"] == request)["attachments"]
    assert listed == [{"id": first.json()["id"], "filename": 'DEMO-27.docx', "size": 15}]
    download = client.get(f"/api/documents/attachments/{listed[0]['id']}")
    assert download.status_code == 200 and b"".join(download.streaming_content) == 'DEMO-ATTACHMENT'.encode()
    answer = client.post(f"/api/documents/{request}/replies",
                         {"requestId": "r-1", "text": 'DEMO-29', "files": [upload("x.pdf")]}, format="multipart")
    assert answer.status_code == 200, answer.json()
    event = sources["objections"].get("/api/integration/v1/events?after=0").json()[-1]
    assert event["documentId"] == "request:1" and event["text"] == 'DEMO-29'
    registered = sources["objections"].post(
        f"/api/integration/v1/replies/{event['replyId']}/review",
        {"status": "accepted", "number": 'DEMO-30', "registeredOn": "2026-12-11"}, format="json").json()
    assert registered["signed"] is True and registered["registrationNumber"] == 'DEMO-30'
    # Срок замечаний истёк во время заполнения
    today("2026-12-12")
    late = client.post(f"/api/documents/{draft}/replies", {"requestId": "r-2", "text": 'DEMO-31'},
                       format="multipart")
    assert late.status_code == 409 and late.json()["code"] == "remarks_expired"
    today("2026-12-11")
    assert client.post(f"/api/documents/{draft}/replies", {"requestId": "r-3", "text": 'DEMO-31'},
                       format="multipart").status_code == 200
    # Окончательный ответ закрывает действия и меняет статус жалобы
    send("commission-request", "request:2", action={"type": "reply"})
    send("final-answer", "motivated_response:1")
    state = client.get("/api/complaints").json()["submitted"][0]
    assert state["status"] == "finalReceived"
    second = next(d for c in client.get("/api/cabinet").json()["cases"] for d in c["documents"]
                  if d["sourceId"] == "request:2")
    assert second["action"]["closed"] is True and second["action"]["pending"] is False
    closed = client.post(f"/api/documents/{second['id']}/replies", {"requestId": "r-4", "text": 'DEMO-32'},
                         format="multipart")
    assert closed.status_code == 409 and closed.json()["code"] == "review_closed"


def test_appeal_registered_by_the_working_body_takes_the_same_replies(sources, packet, login, today):
    """Обращение внёс рабочий орган «Возражений» (жалобы в кабинете нет): на запрос комиссии и проект решения объект
    отвечает так же — подписанным ответом, событие уходит источнику (тестирование 15.12.2026)."""
    send = lambda kind, doc_id, **document: sources["objections"].post(  # noqa: E731
        "/api/integration/v1/deliveries", review_packet(packet, "appeal-77", kind, doc_id, **document), format="json")
    request = send("commission-request", "request:1", action={"type": "reply"}).json()["documentId"]
    draft = send("draft-decision", "decision_project:1", action={"type": "reply"}).json()["documentId"]
    Document.objects.filter(pk=draft).update(received_at=datetime(2026, 12, 10, 6, 0, tzinfo=UTC))  # срок замечаний
    client = login("rep", AUDITOR)
    [case] = client.get("/api/cabinet").json()["cases"]
    assert (case["source"], case["complaintId"]) == ("objections", None)
    assert all(d["action"]["pending"] for d in case["documents"])
    for document_id, text in ((request, 'DEMO-29'), (draft, 'DEMO-31')):
        answer = client.post(f"/api/documents/{document_id}/replies", {
            "requestId": "r-" + text, "text": text, "leader": ' SYNTHETIC-REP ', "leaderPosition": 'TEST-POSITION',
        }, format="multipart")
        assert answer.status_code == 200, answer.json()
    events = [e for e in sources["objections"].get("/api/integration/v1/events?after=0").json() if e["type"] == "reply"]
    assert [(e["caseId"], e["documentId"], e["text"]) for e in events] == [
        ("appeal-77", "request:1", 'DEMO-29'), ("appeal-77", "decision_project:1", 'DEMO-31')]
    replies = [d["replies"][0] for d in client.get("/api/cabinet").json()["cases"][0]["documents"]]
    assert all(reply["signed"] for reply in replies)
    # Руководитель объекта - в подпись письма: и в кабинете, и в событии модулю
    assert {(x["leader"], x["leaderPosition"]) for x in [*events, *replies]} == {('SYNTHETIC-REP', 'TEST-POSITION')}


def point_request(client, document_id, request_id, **fields):
    return client.post(f"/api/documents/{document_id}/replies", {"requestId": request_id, **fields},
                       format="multipart")


def test_point_requests(sources, packet, login, today):
    document_id = deliver(sources, packet, "prescription", "pr-1", number="PR-1", points=POINTS)
    client = login("rep", AUDITOR)
    codes = lambda **fields: point_request(client, document_id, "q-0", **fields).json()["code"]  # noqa: E731
    assert codes(pointId="p-1") == "point_action_required"
    assert codes(pointId="p-1", pointAction="remove_point", text="   ") == "removal_reason_required"
    assert codes(pointId="p-1", pointAction="extend_deadline") == "extension_date_required"
    # Продление без приложения, снятие с основанием
    assert point_request(client, document_id, "q-1", pointId="p-1", pointAction="extend_deadline",
                         requestedDeadline="2027-02-15").status_code == 200
    assert point_request(client, document_id, "q-2", pointId="p-2", pointAction="remove_point",
                         text='DEMO-35').status_code == 200
    events = [e for e in sources["prof"].get("/api/integration/v1/events?after=0").json() if e["type"] == "reply"]
    assert (events[0]["pointAction"], events[0]["requestedDeadline"], events[0]["text"]) == (
        "extend_deadline", "2027-02-15", "")
    assert (events[1]["pointAction"], events[1]["text"]) == ("remove_point", 'DEMO-35')
    document = client.get("/api/cabinet").json()["cases"][0]["documents"][0]
    assert document["action"]["pending"] is False  # оба пункта на рассмотрении
    review = lambda event, **body: sources["prof"].post(  # noqa: E731
        f"/api/integration/v1/replies/{event['replyId']}/review", body, format="json")
    assert review(events[0], status="accepted").status_code == 200
    assert review(events[1], status="returned", reason='DEMO-36').status_code == 200
    document = client.get("/api/cabinet").json()["cases"][0]["documents"][0]
    assert document["action"]["pending"] is True  # продлённый пункт снова ждёт ответа, второй возвращён
    replies = {r["pointId"]: r for r in document["replies"]}
    assert replies["p-1"]["status"] == "accepted" and replies["p-1"]["requestedDeadline"] == "2027-02-15"
    assert replies["p-2"]["reviewReason"] == 'DEMO-36'
    # Дополнение к возвращённому запросу с файлом, затем одобренное снятие закрывает пункт
    assert point_request(client, document_id, "q-3", pointId="p-2", pointAction="remove_point", text='DEMO-37',
                         files=[upload("proof.pdf")]).status_code == 200
    last = sources["prof"].get("/api/integration/v1/events?after=0").json()[-1]
    assert last["attachments"][0]["filename"] == "proof.pdf"
    review(last, status="accepted")
    closed = point_request(client, document_id, "q-4", pointId="p-2", pointAction="remove_point", text='DEMO-38')
    assert closed.status_code == 409 and closed.json()["code"] == "point_closed"
    # По продлённому пункту можно направить следующий запрос
    assert point_request(client, document_id, "q-5", pointId="p-1", pointAction="remove_point",
                         text='DEMO-39').status_code == 200
