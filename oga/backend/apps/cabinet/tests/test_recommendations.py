"""Рекомендация ДАВГА в кабинете (постановка 28.12.2026, 9.3): «Для ответа» → исполнение → возврат новой версией с
новым сроком → повторное исполнение → «Исполнена»."""
import io
import zipfile

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.conftest import QUASI, STATE
from apps.notifications.models import OutgoingNotification

from .test_sources import DELIVERIES, reply, review

pytestmark = pytest.mark.django_db

LEADER = {"leader": "TEST-LEADER", "leaderPosition": "Директор"}
FORM = {"text": "Проведена учёба", "executionResult": "training", **LEADER}


@pytest.fixture
def deliver(sources, packet):
    def make(version=1, pdf=None, **action):
        body = packet("appeal-1", STATE, "recommendation", id="recommendation:1", version=version,
                      number=f"В-2026-019-Р2{'-В1' if version > 1 else ''}", text="Устранить нарушения.",
                      action={"type": "reply", "deadline": f"2027-0{version}-15", **action},
                      **({"pdfBase64": pdf} if pdf else {}))
        response = sources["objections"].post(DELIVERIES, body, format="json")
        assert response.status_code == 201, response.json()
        return response.json()["documentId"]

    return make


def documents(client):
    return {d["version"]: d for d in client.get("/api/cabinet").json()["cases"][0]["documents"]}


def test_recommendation_goes_through_rework_to_executed(directory, sources, deliver, login, prints, settings):
    settings.SAQ_NOTIFICATIONS_URL = "https://notify.example.invalid"
    settings.APP_BASE_URL = "https://cabinet.example.invalid"
    first = deliver()
    alice, other = login("alice", STATE, "TEST-ACTOR"), login("bob", QUASI)
    assert other.get(f"/api/documents/{first}/pdf").status_code == 404
    document = documents(alice)[1]
    assert (document["title"], document["action"]["pending"], document["rework"]) == ("Рекомендация", True, False)

    # Обязательные поля табл. 13 и правила файлов
    def code(files=(), **fields):
        return reply(alice, first, files=files, **{**FORM, **fields}).json()["code"]

    assert code(executionResult="x") == "execution_result_required"
    assert code(text=" ") == "reply_text_required"
    assert code(leader="") == "execution_leader_required"
    assert code([SimpleUploadedFile("a.exe", b"1")]) == "execution_files"
    assert code([SimpleUploadedFile("a.pdf", b"1" * (2 * 1024 * 1024 + 1))]) == "execution_files"

    sent = reply(alice, first, files=[SimpleUploadedFile("протокол.pdf", b"%PDF")], **FORM)
    assert sent.status_code == 200, sent.json()
    event = sources["objections"].get("/api/integration/v1/events?after=0").json()[-1]
    assert (event["type"], event["executionResult"], event["leader"]) == ("reply", "training", "TEST-LEADER")
    review(sources["objections"], sent.json()["id"], status="accepted", number="В-2026-019-Р2-О")
    document = documents(alice)[1]
    assert not document["action"]["pending"] and document["replies"][0]["registrationNumber"] == "В-2026-019-Р2-О"

    # Возврат — следующая версия: снова ждёт ответа, прошлый файл можно оставить
    second = deliver(version=2, pdf=prints[1], rework=True)
    returned = documents(alice)[2]
    assert (returned["rework"], returned["action"]["pending"]) == (True, True)
    kept = document["replies"][0]["attachments"][0]["id"]
    again = reply(alice, second, request_id="r2", keepFiles=[kept], **FORM)
    assert again.status_code == 200, again.json()
    assert [a["filename"] for a in documents(alice)[2]["replies"][0]["attachments"]] == ["протокол.pdf"]

    body = {"recipient": STATE, "caseId": "appeal-1", "documentId": "recommendation:1", "version": 2,
            "executedOn": "2026-12-29"}
    for _ in range(2):  # повтор второго уведомления не создаёт
        assert sources["objections"].post("/api/integration/v1/documents/executed", body, format="json").data == {
            "executedOn": "2026-12-29"}
    done = documents(alice)[2]
    assert done["executedOn"] == "2026-12-29" and done["action"]["closed"]
    assert sources["vga"].post("/api/integration/v1/documents/executed", body, format="json").status_code == 404

    assert [n.payload["message"]["ru"] for n in OutgoingNotification.objects.order_by("created_at")] == [
        "В ваш кабинет направлена рекомендация по обращению № № appeal-1. Срок исполнения — 15.01.2027.",
        "Исполнение рекомендации возвращено на доработку. Причина: Устранить нарушения. Новый срок — 15.02.2027.",
        "Исполнение рекомендации по обращению № № appeal-1 принято.",
    ]


def test_kept_file_only_from_the_same_recommendation(directory, sources, deliver, packet, login):
    first = deliver()
    body = packet("appeal-2", STATE, "request", id="request:1", action={"type": "reply"})
    request = sources["objections"].post(DELIVERIES, body, format="json").json()["documentId"]
    alice = login("alice", STATE)
    reply(alice, request, files=[SimpleUploadedFile("чужой.pdf", b"%PDF")], text="Ответ")
    cases = alice.get("/api/cabinet").json()["cases"]
    [foreign] = [a["id"] for c in cases for d in c["documents"] for r in d["replies"] for a in r["attachments"]]
    assert reply(alice, first, keepFiles=[foreign], **FORM).json()["code"] == "files_invalid"


def test_word_shows_the_form_without_number(directory, deliver, login):
    first = deliver()
    body, url = {"text": "Меры <приняты> {date}", **LEADER}, f"/api/documents/{first}/execution-word"
    response = login("alice", STATE, "TEST-ACTOR").post(url, body, format="json")
    xml = zipfile.ZipFile(io.BytesIO(response.content)).read("word/document.xml").decode()
    assert "Меры &lt;приняты&gt; {date}" in xml and "________" in xml
    assert "Директор, ГУ «Управление городской инфраструктуры»" in xml and "TEST-ACTOR" in xml
    assert login("bob", QUASI).post(url, body, format="json").status_code == 404
