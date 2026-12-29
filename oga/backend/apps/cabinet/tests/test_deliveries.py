import pytest
from rest_framework.test import APIClient
from saq_platform.testing import make_service_token

from apps.cabinet.catalog import AUDIT_KINDS, PROF_KINDS
from apps.cabinet.models import Document, Inspection
from apps.conftest import APPRAISER, AUDITOR, CHAMBER, QUASI, STATE, changed, raw, source_client

pytestmark = pytest.mark.django_db

DELIVERIES = "/api/integration/v1/deliveries"


def send(client, body):
    return client.post(DELIVERIES, body, format="json")


def test_only_addressed_documents_of_allowed_kind_and_sector(directory, sources, packet):
    vga, sva, prof = sources["vga"], sources["sva"], sources["prof"]
    for client, recipient, kind in [
        (prof, STATE, "notice"),
        (sva, AUDITOR, "report"),
        (vga, AUDITOR, "report"),
        (prof, QUASI, "notice"),
    ]:
        response = send(client, packet("wrong-sector", recipient, kind))
        assert response.status_code == 422
        assert response.json()["error"] == "Направление не соответствует карточке объекта."
    for client in (vga, sva):
        for kind in ("quality1", "plan", "report-draft", "evidence"):
            assert send(client, packet("internal", STATE, kind)).status_code == 400
        for kind in AUDIT_KINDS:
            assert send(client, packet(f"allow-{kind}", STATE, kind)).status_code == 201
    # Внутреннее аудиторское задание ВГА объекту не направляется; в СВА это код поручения
    assert send(vga, packet("internal-assignment", STATE, "assignment")).status_code == 400
    for kind in ("assignment", "requirement"):
        assert send(sva, packet(f"sva-code-{kind}", STATE, kind)).status_code == 201
    for kind in PROF_KINDS:
        assert send(prof, packet(f"prof-{kind}", AUDITOR, kind)).status_code == 201
    for changes in ({"status": "draft"}, {"audience": "ersop"}):
        assert send(vga, {**packet("draft"), **changes}).status_code == 400
    assert send(vga, {**packet("draft"), "recipient": "000000000999"}).status_code == 422
    # Учётная карточка и пакеты для ЕРСОП в кабинет не входят
    assert send(prof, packet("internal-prof", AUDITOR, "card-1-p")).status_code == 400
    assert not Inspection.objects.filter(source_case_id__in=["draft", "internal", "internal-prof"]).exists()


def test_print_form_must_be_pdf_up_to_20_mb(directory, sources, packet):
    import base64

    not_pdf = send(sources["vga"], changed(packet("bad"), pdfBase64=base64.b64encode(b"<html>").decode()))
    assert not_pdf.status_code == 400
    assert not_pdf.json()["error"] == "Требуется печатная форма в PDF."
    huge = base64.b64encode(b"%PDF-" + b"0" * (20 * 1024 * 1024) + b"%%EOF").decode()
    assert send(sources["vga"], changed(packet("huge"), pdfBase64=huge)).status_code == 400
    assert send(sources["vga"], changed(packet("noisy"), pdfBase64="!!!")).status_code == 400
    bad_period = packet("period")
    bad_period["case"]["end"] = "2025-01-01"
    assert send(sources["vga"], bad_period).status_code == 400


def test_repeated_inspections_versions_and_redelivery(directory, sources, packet, prints, login):
    vga = sources["vga"]
    p = packet("case-2026")
    first = send(vga, p)
    assert first.status_code == 201
    original = first.json()
    archived = packet("case-2025")
    archived["case"].update(start="2025-01-10", end="2025-01-22", status="closed")
    previous = send(vga, archived).json()
    assert original["caseId"] != previous["caseId"]
    assert original["documentId"] != previous["documentId"]

    repeat = send(vga, p)
    assert repeat.status_code == 200
    assert repeat.json() == {**original, "created": False}
    assert Document.objects.filter(inspection_id=original["caseId"]).count() == 1

    assert send(vga, changed(p, number="02")).status_code == 409
    conflict = send(vga, changed(p, pdfBase64=prints[1]))
    assert conflict.status_code == 409
    assert conflict.json()["error"] == "Для изменённой печатной формы требуется новая версия."
    assert send(vga, changed(p, version=2, kind="report")).status_code == 409
    version2 = send(vga, changed(p, version=2, pdfBase64=prints[1])).json()
    assert version2["documentId"] != original["documentId"]

    alice = login("alice", STATE)
    pdf = alice.get(f"/api/documents/{original['documentId']}/pdf")
    assert pdf["Content-Type"] == "application/pdf"
    assert b"".join(pdf.streaming_content) == raw(p["document"]["pdfBase64"])
    v2 = alice.get(f"/api/documents/{version2['documentId']}/pdf?download")
    assert v2["Content-Disposition"].startswith("attachment;")
    assert b"".join(v2.streaming_content) == raw(prints[1])

    receipt = alice.post(f"/api/documents/{original['documentId']}/acknowledge").json()
    case_update = {"recipient": STATE, "case": {**p["case"], "revision": 2, "status": "closed"}}
    assert vga.patch("/api/integration/v1/cases", case_update, format="json").status_code == 200
    # Повтор события старой редакции не откатывает статус
    assert send(vga, p).status_code == 200

    data = alice.get("/api/cabinet").json()
    item = next(c for c in data["cases"] if c["id"] == original["caseId"])
    assert item["status"] == "closed"
    docs = {d["id"]: d for d in item["documents"]}
    assert docs[original["documentId"]]["receipt"] == receipt
    assert docs[version2["documentId"]]["receipt"] is None
    assert next(c for c in data["cases"] if c["id"] == previous["caseId"])["documents"][0]["receipt"] is None


def test_case_update_requires_known_case_and_newer_revision(directory, sources, packet):
    vga = sources["vga"]
    p = packet("case-upd")
    send(vga, p)
    unknown = {"recipient": STATE, "case": {**p["case"], "id": "missing", "revision": 2}}
    assert vga.patch("/api/integration/v1/cases", unknown, format="json").status_code == 404
    same_revision = {"recipient": STATE, "case": {**p["case"], "title": "Другое"}}
    assert vga.patch("/api/integration/v1/cases", same_revision, format="json").status_code == 409
    assert sources["sva"].patch("/api/integration/v1/cases", {"recipient": STATE, "case": {**p["case"], "revision": 3}},
                                format="json").status_code == 404


def test_shared_case_number_is_separate_per_direction_and_recipient(directory, sources, packet, login):
    a = send(sources["vga"], packet("shared", STATE)).json()
    b = send(sources["sva"], packet("shared", STATE)).json()
    c = send(sources["vga"], packet("shared", QUASI)).json()
    assert len({a["caseId"], b["caseId"], c["caseId"]}) == 3
    bob = login("bob", QUASI)
    own = bob.get(f"/api/cabinet?recipient={STATE}").json()
    assert own["profile"]["id"] == QUASI
    assert [row["id"] for row in own["cases"]] == [c["caseId"]]


def test_two_recipients_of_one_audit_get_their_own_files(directory, sources, packet, prints, login):
    first = send(sources["vga"], packet("joint", STATE)).json()
    second = send(sources["vga"], changed(packet("joint", QUASI), pdfBase64=prints[2])).json()
    alice, bob = login("alice", STATE), login("bob", QUASI)
    assert alice.get(f"/api/documents/{second['documentId']}/pdf").status_code == 404
    assert alice.post(f"/api/documents/{second['documentId']}/acknowledge").status_code == 404
    assert b"".join(bob.get(f"/api/documents/{second['documentId']}/pdf").streaming_content) == raw(prints[2])
    assert alice.post(f"/api/documents/{first['documentId']}/acknowledge").status_code == 200
    bob_docs = bob.get("/api/cabinet").json()["cases"][0]["documents"]
    assert bob_docs[0]["receipt"] is None


def test_historical_case_keeps_its_direction_after_category_change(directory, sources, packet, login):
    from apps.directory.services import import_objects

    first = send(sources["prof"], packet("prof-history", AUDITOR, "notice")).json()
    import_objects([{"id": AUDITOR, "sector": "quasi", "name": "ТОО «Аудит Сараптама»"}])
    # Новое дело профконтроля уже недоступно, а исторически поступившее принимает документы
    assert send(sources["prof"], packet("prof-new", AUDITOR, "notice")).status_code == 422
    follow_up = changed(packet("prof-history", AUDITOR, "appointment-act"), id="doc-02")
    assert send(sources["prof"], follow_up).status_code == 201
    case = login("owner", AUDITOR).get("/api/cabinet").json()["cases"]
    assert [(c["id"], c["source"], c["category"]) for c in case] == [(first["caseId"], "prof", "АО")]


def test_appraiser_iin_and_chamber_bin_are_different_cabinets(directory, sources, packet, login):
    send(sources["prof"], packet("appraiser", APPRAISER, "notice"))
    send(sources["prof"], packet("chamber", CHAMBER, "notice"))
    appraiser = login("appraiser", APPRAISER).get("/api/cabinet").json()
    chamber = login("chamber", CHAMBER).get("/api/cabinet").json()
    assert appraiser["profile"]["idType"] == "iin"
    assert [c["category"] for c in appraiser["cases"]] == ["ОЦ"]
    assert [c["category"] for c in chamber["cases"]] == ["ПО"]


def test_source_authentication(directory, sources, packet):
    anonymous = APIClient()
    assert anonymous.post(DELIVERIES, packet("x"), format="json").status_code in (401, 403)
    stranger = source_client("saq-unknown")
    assert stranger.post(DELIVERIES, packet("x"), format="json").status_code == 401
    person = APIClient()
    person.credentials(HTTP_AUTHORIZATION=f"Bearer {make_service_token('saq-vga', username='ivanov')}")
    assert person.get("/api/integration/v1/events").status_code in (401, 403)
    expired = APIClient()
    expired.credentials(HTTP_AUTHORIZATION=f"Bearer {make_service_token('saq-vga', ttl=-60)}")
    assert expired.get("/api/integration/v1/events").status_code == 401
    assert sources["vga"].post(DELIVERIES, "{}", content_type="text/plain").status_code == 415


def test_recipient_of_a_request_may_not_be_the_applicant(directory, sources, packet, login):
    """Запрос по чужому обращению: признак меняется новой редакцией дела (замечание 21.12.2026)."""
    body = packet("foreign", STATE)
    assert send(sources["vga"], body).status_code == 201
    client = login("state", STATE)
    assert client.get("/api/cabinet").json()["cases"][0]["applicant"] is True  # источник признак не передал
    case = {**body["case"], "revision": body["case"]["revision"] + 1, "applicant": False}
    url = "/api/integration/v1/cases"
    assert sources["vga"].patch(url, {"recipient": STATE, "case": case}, format="json").status_code == 200
    assert client.get("/api/cabinet").json()["cases"][0]["applicant"] is False
    bad = {**case, "revision": case["revision"] + 1, "applicant": "нет"}
    assert sources["vga"].patch(url, {"recipient": STATE, "case": bad}, format="json").status_code == 400
