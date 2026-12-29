"""Клиент модуля «Возражения»: передача подписанной жалобы (POST /appeals/) служебным токеном кабинета."""
from datetime import date

import httpx
import requests
from django.conf import settings
from rest_framework import status
from saq_platform.s2s import service_headers

from apps.core.exceptions import Problem


def _fail(code: int = status.HTTP_502_BAD_GATEWAY) -> Problem:
    return Problem(code, "complaint_delivery")


def submit(packet: dict, *, transport=None) -> dict:
    """Возвращает {id, number, registered_on, due_on} принятого обращения. Повтор того же external_id
    возвращает ту же карточку. Любой сбой — Problem: жалоба в кабинете остаётся черновиком."""
    base = settings.OBJECTIONS_API_URL.strip().rstrip("/")
    if not base:
        raise _fail(status.HTTP_503_SERVICE_UNAVAILABLE)
    try:
        with httpx.Client(transport=transport, timeout=settings.OBJECTIONS_TIMEOUT, follow_redirects=False) as http:
            response = http.post(base + "/appeals/", json=packet, headers=service_headers())
    except (httpx.HTTPError, requests.RequestException) as exc:
        raise _fail() from exc
    if response.status_code not in (200, 201):
        raise _fail()
    try:
        appeal = response.json()["appeal"]
        registered = date.fromisoformat(appeal["reg_date"])
        due = date.fromisoformat(appeal["review_deadline"]) if appeal.get("review_deadline") else None
        return {"id": str(appeal["id"]), "number": str(appeal["reg_number"]), "registered_on": registered,
                "due_on": due}
    except (KeyError, TypeError, ValueError) as exc:
        raise _fail() from exc
