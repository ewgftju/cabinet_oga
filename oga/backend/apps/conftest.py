import base64
import copy

import pytest
from django.conf import settings
from rest_framework.test import APIClient
from saq_platform.testing import make_service_token, trust_key

from apps.accounts.models import Representative
from apps.accounts.sessions import create_session
from apps.directory.services import import_objects

STATE = "000000000101"
QUASI = "000000000102"
AUDITOR = "000000000103"
APPRAISER = "000000000105"
CHAMBER = "000000000106"


@pytest.fixture(autouse=True)
def _service_keys():
    with trust_key():
        yield


@pytest.fixture
def directory(db):
    import_objects(
        [
            {"id": STATE, "sector": "state", "name": "ГУ «Управление городской инфраструктуры»", "region": "г. Астана"},
            {"id": QUASI, "sector": "quasi", "name": "АО «Городские сети»"},
            {"id": AUDITOR, "sector": "private", "category": "АО", "name": "ТОО «Аудит Сараптама»"},
            {"id": APPRAISER, "idType": "iin", "sector": "private", "category": "ОЦ", "name": "Оценщик А. Нурова"},
            {"id": CHAMBER, "sector": "private", "category": "ПО", "name": "Палата оценщиков «Өлшем»"},
        ]
    )


def make_pdf(label: str) -> str:
    """Минимальный PDF с уникальным содержимым: кабинет проверяет заголовок %PDF- и маркер %%EOF."""
    body = (
        "%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n"
        "2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\n"
        f"% {label}\ntrailer << /Root 1 0 R >>\n%%EOF\n"
    )
    return base64.b64encode(body.encode()).decode()


@pytest.fixture(scope="session")
def prints() -> list[str]:
    return [make_pdf(f"print-{n}") for n in range(3)]


@pytest.fixture
def pdf(prints) -> str:
    return prints[0]


def source_client(azp: str) -> APIClient:
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {make_service_token(azp)}")
    return client


@pytest.fixture
def sources():
    return {source: source_client(azp) for azp, source in settings.SERVICE_CLIENTS.items()}


@pytest.fixture
def login(directory):
    """Клиент представителя: login(sub, объект) — сессия как после входа через SAQ ID."""

    def make(subject: str, object_id: str, name: str | None = None) -> APIClient:
        representative, _ = Representative.objects.get_or_create(
            issuer=settings.KEYCLOAK_ISSUER,
            subject=subject,
            defaults={"represented_id": object_id, "full_name": name or subject},
        )
        session = create_session(representative, "keycloak")
        client = APIClient()
        client.cookies[settings.API_SESSION_COOKIE_NAME] = session.pk
        return client

    return make


@pytest.fixture
def packet(pdf):
    def make(case_id: str, recipient: str = STATE, kind: str = "instruction", **document) -> dict:
        return {
            "recipient": recipient,
            "status": "sent",
            "audience": "subject",
            "case": {
                "id": case_id,
                "revision": 1,
                "number": f"№ {case_id}",
                "title": "Проверка",
                "issuer": "Орган",
                "start": "2026-01-10",
                "end": "2026-01-22",
                "status": "active",
            },
            "document": {
                "id": "doc-01",
                "version": 1,
                "kind": kind,
                "number": "01",
                "sentAt": "2026-01-10T05:00:00Z",
                "pdfBase64": pdf,
                **document,
            },
        }

    return make


def changed(packet: dict, **document) -> dict:
    result = copy.deepcopy(packet)
    result["document"].update(document)
    return result


def raw(b64: str) -> bytes:
    return base64.b64decode(b64)
