"""Правила кабинета: приём отправок от модулей SAQ, ознакомление, ответы объекта и события для источников."""
import base64
import binascii
import hashlib
import json
import re
from dataclasses import dataclass
from datetime import date, datetime
from zoneinfo import ZoneInfo

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone
from rest_framework import status

from apps.auditlog.facade import AuditLogger
from apps.core.exceptions import Problem, invalid, not_found
from apps.directory.models import SaqObject
from apps.directory.services import DirectoryError, clean_entry
from apps.notifications.services import (
    enqueue_document_received,
    enqueue_recommendation_executed,
    enqueue_reply_returned,
)

from . import catalog, complaints, workdays
from .models import (
    Acknowledgement,
    ActionType,
    Document,
    DocumentAttachment,
    EventStream,
    Inspection,
    Opening,
    Reply,
    ReplyAttachment,
    ReplyStatus,
    SourceEvent,
)

PDF_LIMIT = 20 * 1024 * 1024
ATTACHMENT_LIMIT = 8 * 1024 * 1024
# Файлы исполнения рекомендации — по правилам «Возражений»
EXECUTION_FILE_LIMIT = 2 * 1024 * 1024
EXECUTION_EXTENSIONS = (".pdf", ".png", ".jpg", ".jpeg", ".doc", ".docx", ".xls", ".xlsx", ".txt")
ATTACHMENTS_TOTAL = 25 * 1024 * 1024
ATTACHMENTS_MAX = 10
TEXT_LIMIT = 8000
EVENTS_PAGE = 100
ACTIVE = (ReplyStatus.SUBMITTED, ReplyStatus.ACCEPTED)

_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_INSTANT = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$")
_BASE64 = re.compile(r"^[A-Za-z0-9+/]+={0,2}$")


@dataclass(frozen=True)
class Actor:
    """Представитель, выполняющий действие: id — sub учётки SAQ ID, name — ФИО."""

    id: str
    name: str


def local_today() -> date:
    return timezone.now().astimezone(ZoneInfo(settings.CABINET_TIME_ZONE)).date()


def _text(value, limit: int = 500) -> bool:
    return isinstance(value, str) and bool(value.strip()) and len(value) <= limit


def _positive(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and 0 < value <= 2**31 - 1


def _day(value) -> date | None:
    if not isinstance(value, str) or not _DAY.match(value):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def _instant(value) -> datetime | None:
    if not isinstance(value, str) or not _INSTANT.match(value) or _day(value[:10]) is None:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def _require(ok: bool, key: str) -> None:
    if not ok:
        raise invalid(key)


def _decode(value, limit: int) -> bytes:
    _require(
        isinstance(value, str) and 0 < len(value) <= (limit + 2) // 3 * 4 and bool(_BASE64.match(value)),
        "bad_attachment",
    )
    try:
        raw = base64.b64decode(value, validate=True)
    except binascii.Error as exc:
        raise invalid("bad_attachment") from exc
    _require(len(raw) <= limit and base64.b64encode(raw).decode("ascii") == value, "bad_attachment")
    return raw


def _sha256(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def _stamp(value: datetime) -> str:
    return value.isoformat().replace("+00:00", "Z")


# --- Приём отправок


def _case_fields(data) -> dict:
    c = data if isinstance(data, dict) else {}
    start = _day(c.get("start"))
    end = _day(c.get("end")) if c.get("end") is not None else None
    _require(
        _text(c.get("id"), 160)
        and _text(c.get("number"), 100)
        and _text(c.get("title"))
        and _text(c.get("issuer"))
        and _positive(c.get("revision"))
        and start is not None
        and (c.get("end") is None or (end is not None and end >= start))
        and c.get("status") in catalog.CASE_STATUSES
        and isinstance(c.get("applicant", True), bool),
        "case_fields",
    )
    return {
        "number": c["number"],
        "title": c["title"],
        "issuer": c["issuer"],
        "start": start,
        "end": end,
        "status": c["status"],
        "applicant": c.get("applicant", True),
    }


def _same_case(inspection: Inspection, fields: dict) -> bool:
    return all(getattr(inspection, key) == value for key, value in fields.items())


def _upsert_case(recipient: SaqObject, source: str, data: dict, fields: dict, allow_create: bool) -> Inspection:
    inspection = (
        Inspection.objects.select_for_update()
        .filter(recipient=recipient, source=source, source_case_id=data["id"])
        .first()
    )
    if inspection is None:
        if not allow_create:
            raise not_found()
        return Inspection.objects.create(
            recipient=recipient,
            source=source,
            source_case_id=data["id"],
            revision=data["revision"],
            sector=recipient.sector,
            category=recipient.category if source == "prof" else "",
            **fields,
        )
    if data["revision"] == inspection.revision and not _same_case(inspection, fields):
        raise Problem(status.HTTP_409_CONFLICT, "case_revision_conflict")
    if data["revision"] > inspection.revision:
        # Для реквизитов и статуса действует последняя редакция; повтор старой не откатывает статус
        for key, value in fields.items():
            setattr(inspection, key, value)
        inspection.revision = data["revision"]
        inspection.save()
    return inspection


def _card(packet: dict) -> dict | None:
    """Карточка получателя от источника: {idType, sector, category, name, region}; БИН/ИИН — recipient."""
    raw = packet.get("recipientCard")
    if raw is None:
        return None
    _require(isinstance(raw, dict), "card_invalid")
    if "id" in raw and raw["id"] != packet.get("recipient"):
        raise invalid("card_mismatch")
    try:
        card = clean_entry({**raw, "id": packet.get("recipient")})
    except DirectoryError as exc:
        raise invalid("card_invalid") from exc
    card.pop("id")
    return card


def _recipient(packet: dict, card: dict | None = None) -> SaqObject:
    """Блокирует карточку получателя (упорядочивает параллельные доставки одному адресату) и при наличии
    карточки от источника создаёт или обновляет её."""
    recipient_id = packet.get("recipient")
    if not isinstance(recipient_id, str):
        raise Problem(status.HTTP_422_UNPROCESSABLE_ENTITY, "unknown_recipient")
    recipient = SaqObject.objects.select_for_update().filter(pk=recipient_id).first()
    if card is not None:
        if recipient is None:
            # ON CONFLICT DO NOTHING: параллельная первая доставка тому же БИН дождётся вставки и не упадёт
            SaqObject.objects.bulk_create([SaqObject(id=recipient_id, **card)], ignore_conflicts=True)
            recipient = SaqObject.objects.select_for_update().get(pk=recipient_id)
        if any(getattr(recipient, key) != value for key, value in card.items()):
            for key, value in card.items():
                setattr(recipient, key, value)
            recipient.save()
    if recipient is None:
        raise Problem(status.HTTP_422_UNPROCESSABLE_ENTITY, "unknown_recipient")
    return recipient


def _points(raw) -> list[dict]:
    _require(isinstance(raw, list) and 0 < len(raw) <= 200, "bad_points")
    points = []
    for point in raw:
        _require(
            isinstance(point, dict)
            and _text(point.get("id"), 80)
            and _text(point.get("text"), 3000)
            and _day(point.get("deadline")) is not None,
            "bad_point",
        )
        points.append({"id": point["id"], "text": point["text"], "deadline": point["deadline"]})
    _require(len({p["id"] for p in points}) == len(points), "bad_points")
    return points


def _action(document: dict) -> dict:
    """Действие, которого источник ждёт от объекта. Пункты без action — ответ по пунктам (как в профконтроле)."""
    raw = document.get("action")
    if raw is None:
        raw = {"type": "points"} if document.get("points") else {}
    _require(isinstance(raw, dict), "bad_action")
    kind = raw.get("type", "")
    _require(kind in ("", *catalog.ACTIONS), "bad_action")
    deadline = None
    if raw.get("deadline") is not None:
        deadline = _day(raw.get("deadline"))
        _require(deadline is not None, "bad_action")
    result = {"action_type": kind, "action_deadline": deadline, "points": [], "action_options": [],
              "allow_refusal": False, "rework": raw.get("rework", False)}
    _require(isinstance(result["rework"], bool), "bad_action")
    if kind == "points":
        result["points"] = _points(document.get("points"))
    else:
        _require(not document.get("points"), "points_not_allowed")
    if kind == "decision":
        options = raw.get("options") or list(catalog.DECISIONS)
        _require(
            isinstance(options, list) and bool(options) and all(o in catalog.DECISIONS for o in options)
            and len(set(options)) == len(options),
            "bad_action",
        )
        result["action_options"] = options
    if kind == "reply":
        _require(isinstance(raw.get("allowRefusal", False), bool), "bad_action")
        result["allow_refusal"] = raw.get("allowRefusal", False)
    return result


def _custom_title(kind: str, document: dict) -> tuple[str, str]:
    if kind != catalog.OTHER:
        _require(document.get("title") is None, "bad_document")
        return "", ""
    title, title_kk = document.get("title"), document.get("titleKk")
    _require(_text(title, 300) and (title_kk is None or _text(title_kk, 300)), "bad_document")
    return title.strip(), (title_kk or "").strip()


def deliver(source: str, packet) -> dict:
    """Регистрирует отправленную объекту версию документа. Точный повтор возвращает прежний результат."""
    _require(isinstance(packet, dict), "invalid_json")
    case_data = packet.get("case") if isinstance(packet.get("case"), dict) else {}
    document = packet.get("document") if isinstance(packet.get("document"), dict) else {}
    fields = _case_fields(case_data)
    _require(
        packet.get("audience") == "subject"
        and packet.get("status") == "sent"
        and isinstance(packet.get("recipient"), str),
        "not_addressed",
    )
    card = _card(packet)
    kind = catalog.SOURCE_ALIASES.get(source, {}).get(document.get("kind"), document.get("kind"))
    sent_at = _instant(document.get("sentAt"))
    _require(
        isinstance(kind, str)
        and catalog.document_title(source, kind) is not None
        and _text(document.get("id"), 160)
        and _text(document.get("number"), 100)
        and _positive(document.get("version"))
        and sent_at is not None,
        "bad_document",
    )
    custom_title, custom_title_kk = _custom_title(kind, document)
    action = _action(document)
    # Необязательные сведения вне реквизитов версии: дата документа, текст запроса, данные для жалобы
    issued, body = document.get("issuedOn"), document.get("text")
    _require(issued is None or _day(issued) is not None, "bad_document")
    _require(body is None or (isinstance(body, str) and len(body) <= TEXT_LIMIT), "bad_document")
    extra = {}
    if issued is not None:
        extra["issued_on"] = _day(issued)
    if body is not None:
        extra["body"] = body.strip()
    if document.get("appeal") is not None:
        extra["appeal"] = complaints.clean_appeal(document["appeal"])
    pdf = _decode(document.get("pdfBase64"), PDF_LIMIT)
    _require(pdf.startswith(b"%PDF-") and b"%%EOF" in pdf[-1024:], "pdf_required")
    digest = _sha256(pdf)
    meta = {"kind": kind, "number": document["number"], "sent_at": sent_at, "custom_title": custom_title,
            "custom_title_kk": custom_title_kk, **action}

    with transaction.atomic():
        recipient = _recipient(packet, card)
        exists = Inspection.objects.filter(recipient=recipient, source=source, source_case_id=case_data["id"]).exists()
        if not exists and source not in recipient.directions:
            raise Problem(status.HTTP_422_UNPROCESSABLE_ENTITY, "direction_mismatch")
        inspection = _upsert_case(recipient, source, case_data, fields, allow_create=True)
        same = Document.objects.filter(
            inspection=inspection, source_document_id=document["id"], version=document["version"]
        ).first()
        if same is not None:
            if same.pdf_sha256 != digest or any(getattr(same, key) != value for key, value in meta.items()):
                raise Problem(status.HTTP_409_CONFLICT, "new_version_required")
            if any(getattr(same, key) != value for key, value in extra.items()):
                for key, value in extra.items():
                    setattr(same, key, value)
                same.save(update_fields=list(extra))
            return {"caseId": str(inspection.id), "documentId": str(same.id), "created": False}
        prior = Document.objects.filter(inspection=inspection, source_document_id=document["id"]).first()
        if prior is not None and prior.kind != kind:
            raise Problem(status.HTTP_409_CONFLICT, "kind_changed")
        created = Document(
            inspection=inspection,
            source_document_id=document["id"],
            version=document["version"],
            pdf_sha256=digest,
            pdf_size=len(pdf),
            **meta,
            **extra,
        )
        created.pdf.save("print.pdf", ContentFile(pdf), save=False)
        created.save()
        enqueue_document_received(created)
        AuditLogger.business(action="cabinet.document.delivered", outcome="success", object=created,
                             related=inspection)
        return {"caseId": str(inspection.id), "documentId": str(created.id), "created": True}


def attach_to_document(source: str, data) -> tuple[dict, bool]:
    """POST /documents/attachments: источник досылает приложение к уже направленной версии документа (файлы к
    запросу Апелляционной комиссии). Повтор с тем же id и тем же файлом возвращает прежнюю запись."""
    _require(isinstance(data, dict), "invalid_json")
    _require(
        _names_version(data)
        and _text(data.get("id"), 160)
        and _text(data.get("filename"), 255),
        "bad_attachment",
    )
    raw = _decode(data.get("contentBase64"), ATTACHMENT_LIMIT)
    digest = _sha256(raw)
    with transaction.atomic():
        document = _source_version(source, data)
        prior = DocumentAttachment.objects.filter(document=document, source_id=data["id"]).first()
        if prior is not None:
            if prior.sha256 != digest:
                raise Problem(status.HTTP_409_CONFLICT, "attachment_conflict")
            return {"id": str(prior.id)}, False
        _require(document.attachments.count() < ATTACHMENTS_MAX, "files_invalid")
        attachment = DocumentAttachment(document=document, source_id=data["id"],
                                        filename=data["filename"].strip()[-255:], sha256=digest, size=len(raw))
        attachment.file.save("attachment", ContentFile(raw), save=False)
        attachment.save()
        AuditLogger.business(action="cabinet.document.attachment_delivered", outcome="success", object=document)
        return {"id": str(attachment.id)}, True


def update_case(source: str, packet) -> dict:
    """Обновляет реквизиты и статус уже полученного дела. Нужна увеличенная case.revision."""
    _require(isinstance(packet, dict), "invalid_json")
    case_data = packet.get("case") if isinstance(packet.get("case"), dict) else {}
    fields = _case_fields(case_data)
    card = _card(packet)
    with transaction.atomic():
        recipient = _recipient(packet, card)
        inspection = _upsert_case(recipient, source, case_data, fields, allow_create=False)
        AuditLogger.business(action="cabinet.case.updated", outcome="success", object=inspection)
        return {"caseId": str(inspection.id), "created": False}


# --- Действия представителя


def owned_document(recipient_id: str, document_id, *, lock: bool = False) -> Document:
    query = Document.objects.select_related("inspection")
    if lock:
        query = query.select_for_update()
    document = query.filter(pk=document_id, inspection__recipient_id=recipient_id).first()
    if document is None:
        raise not_found()
    return document


def _publish(document: Document, event_type: str, data: dict) -> None:
    source = document.inspection.source
    # Строки счётчиков создаёт миграция; ON CONFLICT DO NOTHING — если таблицу очистили (тесты, восстановление)
    EventStream.objects.bulk_create([EventStream(source=source)], ignore_conflicts=True)
    stream = EventStream.objects.select_for_update().get(source=source)
    stream.last_seq += 1
    stream.save(update_fields=["last_seq"])
    SourceEvent.objects.create(
        source=source,
        seq=stream.last_seq,
        type=event_type,
        payload={
            "type": event_type,
            "recipient": document.inspection.recipient_id,
            "caseId": document.inspection.source_case_id,
            "documentId": document.source_document_id,
            "version": document.version,
            **data,
        },
    )


def receipt_json(receipt: Acknowledgement) -> dict:
    return {"actor": receipt.actor_name, "at": _stamp(receipt.at)}


def record_opening(document: Document, actor: Actor) -> None:
    """Пишет в журнал выдачу печатной формы представителю. Повторное открытие — новая запись."""
    with transaction.atomic():
        opening = Opening.objects.create(document=document, actor_id=actor.id, actor_name=actor.name,
                                         at=timezone.now())
        _publish(document, "opened", {"openingId": str(opening.id), "actor": actor.name, "actorId": actor.id,
                                      "at": _stamp(opening.at)})
        AuditLogger.business(action="cabinet.document.opened", outcome="success", object=document)


def acknowledge(recipient_id: str, document_id, actor: Actor) -> dict:
    """Фиксирует ознакомление с версией. Повторное или одновременное нажатие оставляет первую отметку."""
    with transaction.atomic():
        document = owned_document(recipient_id, document_id, lock=True)
        prior = Acknowledgement.objects.filter(document=document).first()
        if prior is not None:
            return receipt_json(prior)
        receipt = Acknowledgement.objects.create(
            document=document, actor_id=actor.id, actor_name=actor.name, at=timezone.now()
        )
        _publish(document, "acknowledged", {**receipt_json(receipt), "actorId": actor.id})
        AuditLogger.business(action="cabinet.document.acknowledged", outcome="success", object=document)
        return receipt_json(receipt)


def _uploads(files, required: bool) -> list[tuple[str, bytes]]:
    files = list(files or [])
    _require(len(files) <= ATTACHMENTS_MAX, "files_invalid")
    if required:
        _require(bool(files), "file_required")
    result, total = [], 0
    for upload in files:
        _require(0 < upload.size <= ATTACHMENT_LIMIT, "file_required")
        name = (upload.name or "").strip()[-255:]
        raw = upload.read()
        _require(bool(name) and 0 < len(raw) <= ATTACHMENT_LIMIT, "file_required")
        total += len(raw)
        result.append((name, raw))
    _require(total <= ATTACHMENTS_TOTAL, "files_invalid")
    return result


def _reply_fields(document: Document, data) -> dict:
    """Проверяет ответ по виду ожидаемого действия. Возвращает поля ответа без вложений."""
    action = document.action_type
    _require(bool(action), "no_action")
    text = data.get("text", data.get("measures"))
    text = text if isinstance(text, str) else ""
    _require(len(text) <= TEXT_LIMIT, "measures_too_long")
    fields = {"type": action, "point_id": "", "decision": "", "text": text.strip(), "completed_on": None,
              "requested_deadline": None}
    if action == "points":
        point_id = data.get("pointId")
        _require(any(point["id"] == point_id for point in document.points), "point_not_found")
        point_action = data.get("pointAction") or ""
        # Профконтроль принимает по пункту только запрос: снять с контроля или продлить срок
        _require(point_action in catalog.POINT_ACTIONS or (not point_action and document.inspection.source != "prof"),
                 "point_action_required")
        if point_action == "remove_point":
            _require(bool(fields["text"]), "removal_reason_required")
            fields.update(point_id=point_id, decision=point_action)
        elif point_action == "extend_deadline":
            requested = _day(data.get("requestedDeadline"))
            _require(requested is not None, "extension_date_required")
            fields.update(point_id=point_id, decision=point_action, text="", requested_deadline=requested)
        else:
            _require(bool(fields["text"]), "measures_required")
            completed = _day(data.get("completed"))
            _require(completed is not None and completed <= local_today(), "completed_invalid")
            fields.update(point_id=point_id, completed_on=completed)
    elif action == "reply":
        decision = data.get("decision") or "answer"
        _require(decision == "answer" or (decision == "refusal" and document.allow_refusal), "decision_invalid")
        _require(bool(fields["text"]), "reply_text_required")
        fields["decision"] = decision
    else:
        decision = data.get("decision")
        _require(decision in document.action_options, "decision_invalid")
        _require(decision not in catalog.DECISIONS_WITH_TEXT or bool(fields["text"]), "reply_text_required")
        fields["decision"] = decision
    return fields


def _leader(data, key: str) -> str:
    """ФИО или должность руководителя объекта для подписи письма; обязательность проверяет форма кабинета."""
    value = data.get(key)
    return value.strip()[:200] if isinstance(value, str) else ""


def _fingerprint(fields: dict, files: list[tuple[str, bytes]]) -> str:
    body = {**fields, "completed_on": fields["completed_on"].isoformat() if fields["completed_on"] else None,
            "requested_deadline": fields["requested_deadline"].isoformat() if fields["requested_deadline"] else None,
            "files": [[name, _sha256(raw)] for name, raw in files]}
    return _sha256(json.dumps(body, sort_keys=True, ensure_ascii=False).encode())


def reply_json(reply: Reply) -> dict:
    return {
        "id": str(reply.id),
        "type": reply.type,
        "pointId": reply.point_id or None,
        "decision": reply.decision or None,
        "text": reply.text,
        "completed": reply.completed_on.isoformat() if reply.completed_on else None,
        "pointAction": reply.decision if reply.decision in catalog.POINT_ACTIONS else None,
        "requestedDeadline": reply.requested_deadline.isoformat() if reply.requested_deadline else None,
        "signed": bool(reply.signature),
        "registrationNumber": reply.registration_number or None,
        "registeredOn": reply.registered_on.isoformat() if reply.registered_on else None,
        "leader": reply.leader,
        "leaderPosition": reply.leader_position,
        "executionResult": reply.execution_result or None,
        "actor": reply.actor_name,
        "at": _stamp(reply.at),
        "status": reply.status,
        "reviewReason": reply.review_reason or None,
        "reviewedAt": _stamp(reply.reviewed_at) if reply.reviewed_at else None,
        "attachments": [
            {"id": str(a.id), "filename": a.filename, "size": a.size} for a in reply.attachments.all()
        ],
    }


def respond(recipient_id: str, document_id, actor: Actor, data, files) -> dict:
    """Регистрирует ответ объекта. Повтор с тем же requestId возвращает ту же запись. По запросу и решению
    новый ответ возможен, только если предыдущий возвращён; по пунктам дополнение — отдельная запись."""
    document = owned_document(recipient_id, document_id)
    fields = _reply_fields(document, data)
    request_id = data.get("requestId")
    _require(_text(request_id, 100), "retry_response")
    signed = _signed_kind(document)
    if signed:
        fields.update(leader=_leader(data, "leader"), leader_position=_leader(data, "leaderPosition"))
    uploads = _uploads(files, required=fields["type"] == "points" and fields["decision"] not in catalog.POINT_ACTIONS)
    if _is_recommendation(document):
        fields["execution_result"] = data.get("executionResult")
        uploads = _kept_files(document, data) + uploads
        _check_execution(fields, uploads)
    fingerprint = _fingerprint(fields, uploads)
    # Ответ на запрос, замечания Апелляционной комиссии и исполнение рекомендации подписываются ЭЦП представителя.
    # shortcut: проверки сертификата НУЦ РК в SAQ пока нет — фиксируются подписант и отпечаток содержания
    signature = f"stub:{actor.id}:{fingerprint[:16]}" if signed else ""

    with transaction.atomic():
        document = owned_document(recipient_id, document_id, lock=True)
        prior = Reply.objects.filter(document=document, actor_id=actor.id, request_id=request_id).first()
        if prior is not None:
            if prior.fingerprint != fingerprint:
                raise Problem(status.HTTP_409_CONFLICT, "response_conflict")
            return {"id": str(prior.id)}
        if fields["type"] != "points" and document.replies.filter(status__in=ACTIVE).exists():
            raise Problem(status.HTTP_409_CONFLICT, "reply_exists")
        if fields["type"] == "points" and fields["decision"]:
            if document.inspection.status == "closed":
                raise Problem(status.HTTP_409_CONFLICT, "case_closed")
            earlier = Reply.objects.filter(
                document__inspection=document.inspection,
                document__source_document_id=document.source_document_id, point_id=fields["point_id"],
            )
            if point_progress(list(earlier), fields["point_id"])["state"] == "accepted":
                raise Problem(status.HTTP_409_CONFLICT, "point_closed")
        if document.executed_on is not None:
            raise Problem(status.HTTP_409_CONFLICT, "reply_exists")
        _review_open(document)
        reply = Reply.objects.create(
            document=document, request_id=request_id, actor_id=actor.id, actor_name=actor.name,
            at=timezone.now(), fingerprint=fingerprint, signature=signature, **fields,
        )
        for position, (name, raw) in enumerate(uploads):
            attachment = ReplyAttachment(reply=reply, position=position, filename=name, sha256=_sha256(raw),
                                         size=len(raw))
            attachment.file.save("attachment", ContentFile(raw), save=False)
            attachment.save()
        payload = reply_json(reply)
        event = {key: payload[key] for key in ("type", "pointId", "decision", "text", "completed", "pointAction",
                                               "requestedDeadline", "leader", "leaderPosition", "executionResult",
                                               "attachments")}
        _publish(document, "reply", {"replyId": payload["id"], "replyType": event.pop("type"), **event,
                                     "actor": actor.name, "actorId": actor.id, "at": payload["at"]})
        AuditLogger.business(action=f"cabinet.reply.{fields['type']}", outcome="success", object=reply,
                             related=document)
        return {"id": str(reply.id)}


# --- Документы Апелляционной комиссии по рассмотрению жалобы


def _review_kind(document: Document) -> bool:
    """Запрос комиссии или проект решения: объект отвечает подписанным документом."""
    return document.inspection.source == "objections" and document.kind in catalog.REVIEW_REPLY_KINDS


def _is_recommendation(document: Document) -> bool:
    return document.inspection.source == "objections" and document.kind == catalog.RECOMMENDATION


def _signed_kind(document: Document) -> bool:
    return _review_kind(document) or _is_recommendation(document)


def _kept_files(document: Document, data) -> list[tuple[str, bytes]]:
    """Файлы прошлого ответа, оставленные в форме «Доработать исполнение» (keepFiles — их id)."""
    keep = data.getlist("keepFiles") if hasattr(data, "getlist") else data.get("keepFiles") or []
    kept = []
    for attachment_id in keep:
        attachment = attachment_for_recipient(document.inspection.recipient_id, attachment_id)
        source = attachment.reply.document
        _require((source.inspection_id, source.source_document_id)
                 == (document.inspection_id, document.source_document_id), "files_invalid")
        with attachment.file.open("rb") as stream:
            kept.append((attachment.filename, stream.read()))
    return kept


def _check_execution(fields: dict, uploads: list[tuple[str, bytes]]) -> None:
    """Обязательные поля исполнения рекомендации (постановка 28.12.2026, табл. 13) и правила его файлов."""
    _require(fields["execution_result"] in catalog.EXECUTION_RESULTS, "execution_result_required")
    _require(bool(fields["leader"] and fields["leader_position"]), "execution_leader_required")
    _require(len(uploads) <= ATTACHMENTS_MAX, "files_invalid")
    _require(all(len(raw) <= EXECUTION_FILE_LIMIT and name.lower().endswith(EXECUTION_EXTENSIONS)
                 for name, raw in uploads), "execution_files")


def review_deadline(document: Document) -> date | None:
    """Срок ответа объекта. Замечания к проекту решения Апелляционной комиссии — 2 рабочих дня с даты его
    поступления в кабинет, день поступления — первый (поступил 14.12 — замечания до 15.12 включительно);
    срок считает кабинет по своей дате получения. У остальных документов — срок источника."""
    if document.kind != catalog.DRAFT_DECISION or document.inspection.source != "objections":
        return document.action_deadline
    if not document.action_type:
        return None
    received = document.received_at.astimezone(ZoneInfo(settings.CABINET_TIME_ZONE)).date()
    return workdays.nth_working_day(received, catalog.REMARKS_WORKING_DAYS)


def _final_received(document: Document) -> bool:
    return Document.objects.filter(inspection=document.inspection, kind=catalog.FINAL_ANSWER).exists()


def _review_closed(document: Document) -> bool:
    """Ответ по документу комиссии больше не принимается: получен окончательный ответ или истёк срок замечаний."""
    if not _review_kind(document):
        return False
    deadline = review_deadline(document)
    expired = document.kind == catalog.DRAFT_DECISION and deadline is not None and deadline < local_today()
    return expired or _final_received(document)


def _review_open(document: Document) -> None:
    if not _review_kind(document):
        return
    deadline = review_deadline(document)
    if document.kind == catalog.DRAFT_DECISION and deadline is not None and deadline < local_today():
        raise Problem(status.HTTP_409_CONFLICT, "remarks_expired")
    if _final_received(document):
        raise Problem(status.HTTP_409_CONFLICT, "review_closed")


# --- Для модулей-источников


def review_reply(source: str, reply_id, data) -> dict:
    """Источник принимает ответ объекта или возвращает его с причиной; объект получает уведомление."""
    _require(isinstance(data, dict), "invalid_json")
    decision = data.get("status")
    reason = data.get("reason")
    _require(decision in (ReplyStatus.ACCEPTED, ReplyStatus.RETURNED), "review_invalid")
    _require(decision == ReplyStatus.ACCEPTED or _text(reason, TEXT_LIMIT), "review_invalid")
    with transaction.atomic():
        reply = (
            Reply.objects.select_for_update()
            .select_related("document__inspection")
            .filter(pk=reply_id, document__inspection__source=source)
            .first()
        )
        if reply is None:
            raise not_found()
        reason = (reason or "").strip() if decision == ReplyStatus.RETURNED else ""
        # Регистрационные реквизиты ответа в модуле (номер и дата) можно передать вместе с приёмом или позже
        number, registered = data.get("number"), data.get("registeredOn")
        _require(number is None or _text(number, 100), "review_invalid")
        _require(registered is None or _day(registered) is not None, "review_invalid")
        if number is not None or registered is not None:
            reply.registration_number = (number or reply.registration_number).strip()
            reply.registered_on = _day(registered) or reply.registered_on
            reply.save(update_fields=["registration_number", "registered_on"])
        if reply.status == decision and reply.review_reason == reason:
            return reply_json(reply)
        if reply.status != ReplyStatus.SUBMITTED:
            raise Problem(status.HTTP_409_CONFLICT, "review_conflict")
        reply.status, reply.review_reason, reply.reviewed_at = decision, reason, timezone.now()
        reply.save(update_fields=["status", "review_reason", "reviewed_at"])
        if decision == ReplyStatus.RETURNED:
            enqueue_reply_returned(reply)
        AuditLogger.business(action=f"cabinet.reply.{decision}", outcome="success", object=reply)
        return reply_json(reply)


def _source_version(source: str, data) -> Document:
    """Версия документа по идентификаторам источника, под блокировкой."""
    document = (
        Document.objects.select_for_update()
        .filter(
            inspection__source=source,
            inspection__recipient_id=data["recipient"],
            inspection__source_case_id=data["caseId"],
            source_document_id=data["documentId"],
            version=data["version"],
        )
        .first()
    )
    if document is None:
        raise not_found()
    return document


def _names_version(data) -> bool:
    return (isinstance(data.get("recipient"), str) and _text(data.get("caseId"), 160)
            and _text(data.get("documentId"), 160) and _positive(data.get("version")))


def record_executed(source: str, data) -> dict:
    """ДАВГА принял исполнение рекомендации: статус «Исполнена», объекту — уведомление. Повтор ничего не меняет."""
    _require(isinstance(data, dict), "invalid_json")
    executed_on = _day(data.get("executedOn"))
    _require(_names_version(data) and executed_on is not None, "bad_document")
    with transaction.atomic():
        document = _source_version(source, data)
        _require(_is_recommendation(document), "bad_document")
        if document.executed_on is None:
            document.executed_on = executed_on
            document.save(update_fields=["executed_on"])
            enqueue_recommendation_executed(document)
            AuditLogger.business(action="cabinet.recommendation.executed", outcome="success", object=document)
        return {"executedOn": document.executed_on.isoformat()}


def record_source_receipt(source: str, data) -> tuple[dict, bool]:
    """Ознакомление, зафиксированное в модуле-источнике (нарочно, на бумаге или с прежней версией документа):
    версия в кабинете больше не ждёт отметки объекта. События источнику не создаёт — он сам его прислал.
    Отметку, уже поставленную объектом, не заменяет."""
    _require(isinstance(data, dict), "invalid_json")
    at = _instant(data.get("at"))
    _require(_names_version(data) and _text(data.get("actor"), 255) and at is not None, "bad_receipt")
    with transaction.atomic():
        document = _source_version(source, data)
        prior = Acknowledgement.objects.filter(document=document).first()
        if prior is not None:
            return receipt_json(prior), False
        receipt = Acknowledgement.objects.create(
            document=document, actor_id=f"source:{source}", actor_name=data["actor"].strip()[:255],
            at=min(at, timezone.now()),
        )
        AuditLogger.business(action="cabinet.document.acknowledged_by_source", outcome="success", object=document)
        return receipt_json(receipt), True


def events(source: str, after) -> list[dict]:
    try:
        cursor = int(after)
    except (TypeError, ValueError):
        cursor = -1
    _require(0 <= cursor <= 2**63 - 1, "bad_cursor")
    rows = SourceEvent.objects.filter(source=source, seq__gt=cursor).order_by("seq")[:EVENTS_PAGE]
    return [{"seq": row.seq, **row.payload} for row in rows]


def attachment_for_source(source: str, attachment_id) -> ReplyAttachment:
    attachment = ReplyAttachment.objects.filter(
        pk=attachment_id, reply__document__inspection__source=source
    ).first()
    if attachment is None:
        raise not_found()
    return attachment


def document_attachment_for_recipient(recipient_id: str, attachment_id) -> DocumentAttachment:
    attachment = DocumentAttachment.objects.filter(
        pk=attachment_id, document__inspection__recipient_id=recipient_id
    ).first()
    if attachment is None:
        raise not_found()
    return attachment


def attachment_for_recipient(recipient_id: str, attachment_id) -> ReplyAttachment:
    attachment = ReplyAttachment.objects.filter(
        pk=attachment_id, reply__document__inspection__recipient_id=recipient_id
    ).first()
    if attachment is None:
        raise not_found()
    return attachment


# --- Реестр для кабинета


def point_progress(replies: list[Reply], point_id: str) -> dict:
    """Состояние пункта предписания по ответам объекта со всех версий документа.
    Принятое снятие (или принятый ответ прежнего образца) закрывает пункт; одобренное продление
    меняет действующий срок, пункт остаётся на контроле и снова ждёт ответа."""
    own = sorted((r for r in replies if r.point_id == point_id), key=lambda r: r.at)
    closing = next((r for r in own if r.status == ReplyStatus.ACCEPTED and r.decision != "extend_deadline"), None)
    approved = [r for r in own if r.status == ReplyStatus.ACCEPTED and r.decision == "extend_deadline"
                and r.requested_deadline]
    applied = max(approved, key=lambda r: r.reviewed_at or r.at, default=None)
    state = "awaiting"
    if closing is not None:
        state = "accepted"
    elif own and own[-1].status in (ReplyStatus.SUBMITTED, ReplyStatus.RETURNED):
        state = own[-1].status
    return {
        "state": state,
        "removed": closing is not None and closing.decision == "remove_point",
        "approvedDeadline": applied.requested_deadline.isoformat() if applied else None,
    }


def action_pending(document: Document, replies: list[Reply]) -> bool:
    """Ждёт ли документ ответа объекта: по каждому пункту / по документу нет направленного или принятого."""
    active = [r for r in replies if r.status in ACTIVE]
    if document.action_type == ActionType.POINTS:
        return any(point_progress(replies, point["id"])["state"] in ("awaiting", "returned")
                   for point in document.points)
    if document.action_type in (ActionType.REPLY, ActionType.DECISION):
        return not active and document.executed_on is None and not _review_closed(document)
    return False


def _action_json(document: Document, replies: list[Reply]) -> dict | None:
    if not document.action_type:
        return None
    deadline = review_deadline(document)
    return {
        "type": document.action_type,
        "deadline": deadline.isoformat() if deadline else None,
        "options": document.action_options,
        "allowRefusal": document.allow_refusal,
        "pending": action_pending(document, replies),
        "closed": _review_closed(document) or document.executed_on is not None,
    }


def cabinet_json(recipient: SaqObject, actor: Actor, lang: str = "ru") -> dict:
    """Реестр объекта целиком: дела, версии документов, отметки и ответы."""
    inspections = list(Inspection.objects.filter(recipient=recipient))
    documents = list(
        Document.objects.filter(inspection__recipient=recipient)
        .select_related("receipt", "inspection")
        .prefetch_related("replies__attachments", "attachments")
        .order_by("received_at")
    )
    # Ответы по пунктам относятся к документу, а не к версии: новая версия предписания (продлён срок) не делает
    # отвеченные пункты снова ожидающими ответа
    replies_by_source: dict = {}
    for document in documents:
        replies_by_source.setdefault((document.inspection_id, document.source_document_id), []).extend(
            document.replies.all()
        )
    newest: dict = {}
    for document in documents:
        key = (document.inspection_id, document.source_document_id)
        newest[key] = max(newest.get(key, 0), document.version)
    linked = complaints.linked_cases(recipient.id)
    by_case: dict = {}
    for document in documents:
        try:
            receipt = receipt_json(document.receipt)
        except Acknowledgement.DoesNotExist:
            receipt = None
        replies = list(document.replies.all())
        answered = (
            replies_by_source[(document.inspection_id, document.source_document_id)]
            if document.action_type == ActionType.POINTS else replies
        )
        by_case.setdefault(document.inspection_id, []).append(
            {
                "id": str(document.id),
                "sourceId": document.source_document_id,
                "version": document.version,
                "kind": document.kind,
                "title": document.title(lang),
                "number": document.number,
                "sentAt": _stamp(document.sent_at),
                "receivedAt": _stamp(document.received_at),
                "issuedOn": document.issued_on.isoformat() if document.issued_on else None,
                "body": document.body,
                "attachments": [
                    {"id": str(a.id), "filename": a.filename, "size": a.size} for a in document.attachments.all()
                ],
                "complaint": complaints.document_complaint_json(
                    document, lang, newest[(document.inspection_id, document.source_document_id)] == document.version
                ),
                "points": document.points,
                "action": _action_json(document, answered),
                "rework": document.rework,
                "executedOn": document.executed_on.isoformat() if document.executed_on else None,
                "receipt": receipt,
                "replies": [reply_json(r) for r in replies],
            }
        )
    return {
        "profile": profile_json(recipient, actor),
        "cases": [
            {
                "id": str(c.id),
                "source": c.source,
                "category": c.category or None,
                "number": c.number,
                "title": c.title,
                "issuer": c.issuer,
                "start": c.start.isoformat(),
                "end": c.end.isoformat() if c.end else None,
                "status": c.status,
                "applicant": c.applicant,
                "complaintId": linked.get(c.source_case_id) if c.source == "objections" else None,
                "documents": by_case.get(c.id, []),
            }
            for c in inspections
        ],
    }


def profile_json(recipient: SaqObject, actor: Actor) -> dict:
    return {
        "id": recipient.id,
        "idType": recipient.id_type,
        "sector": recipient.sector,
        "category": recipient.category or None,
        "name": recipient.name,
        "region": recipient.region or None,
        "directions": recipient.directions,
        "actor": actor.name,
    }
