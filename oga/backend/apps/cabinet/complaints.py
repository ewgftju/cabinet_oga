"""Жалобы объекта в Апелляционную комиссию на акт о результатах и предписание профконтроля:
сведения для подачи, черновик, подписание и передача в модуль «Возражения», реестр жалоб."""
import base64
import hashlib
import json
import uuid
from datetime import date
from zoneinfo import ZoneInfo

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone
from rest_framework import status

from apps.auditlog.facade import AuditLogger
from apps.core.exceptions import Problem, invalid, not_found
from apps.directory.models import SaqObject

from . import catalog, complaint_pdf, objections, workdays
from .models import (
    Acknowledgement,
    Complaint,
    ComplaintFile,
    ComplaintGround,
    ComplaintStatus,
    Document,
    Inspection,
)

TEXT_LIMIT = 8000
FILE_LIMIT = 8 * 1024 * 1024
FILES_TOTAL = 25 * 1024 * 1024
FILES_MAX = 10
GROUNDS_MAX = 200


def _zone() -> ZoneInfo:
    return ZoneInfo(settings.CABINET_TIME_ZONE)


def _today() -> date:
    return timezone.now().astimezone(_zone()).date()


def _stamp(value) -> str:
    return value.isoformat().replace("+00:00", "Z")


def _day(value) -> date | None:
    try:
        return date.fromisoformat(value) if isinstance(value, str) else None
    except ValueError:
        return None


def _lang_text(entry: dict, key: str, lang: str) -> str:
    """Значение на языке жалобы: источник может передать казахский вариант полем <key>Kk."""
    value = entry.get(key + "Kk") if lang == "kk" else None
    value = value or entry.get(key) or ""
    return value if isinstance(value, str) else str(value)


# --- Сведения источника для подачи жалобы


def clean_appeal(raw) -> dict:
    """Проверяет сведения профконтроля для подачи жалобы и оставляет только известные поля."""
    if not isinstance(raw, dict):
        raise invalid("bad_appeal")

    def day(key: str, source: dict) -> str | None:
        value = source.get(key)
        if value is None:
            return None
        if _day(value) is None:
            raise invalid("bad_appeal")
        return value

    def text(value, limit: int) -> str:
        if value is None:
            return ""
        if not isinstance(value, str) or len(value) > limit:
            raise invalid("bad_appeal")
        return value.strip()

    def rows(key: str) -> list[dict]:
        items = raw.get(key) or []
        if not isinstance(items, list) or len(items) > GROUNDS_MAX:
            raise invalid("bad_appeal")
        result = []
        for item in items:
            if not isinstance(item, dict) or not text(item.get("id"), 160):
                raise invalid("bad_appeal")
            result.append({
                "id": text(item.get("id"), 160),
                "number": text(str(item["number"]) if item.get("number") is not None else None, 40),
                "title": text(item.get("title"), 2000),
                "titleKk": text(item.get("titleKk"), 2000),
                "detail": text(item.get("detail"), 20000),
                "detailKk": text(item.get("detailKk"), 20000),
                "code": text(item.get("code"), 80),
            })
        if len({row["id"] for row in result}) != len(result):
            raise invalid("bad_appeal")
        return result

    result = {
        "knownOn": day("knownOn", raw),
        "signedOn": day("signedOn", raw),
        "violations": rows("violations"),
        "points": rows("points"),
    }
    subject = raw.get("subject")
    if subject is not None:
        if not isinstance(subject, dict):
            raise invalid("bad_appeal")
        result["subject"] = {key: text(subject.get(key), 500)
                             for key in ("id", "name", "nameKk", "location", "locationKk")}
    related = raw.get("relatedAct")
    if related is not None:
        if not isinstance(related, dict) or not text(related.get("number"), 100):
            raise invalid("bad_appeal")
        result["relatedAct"] = {"number": text(related.get("number"), 100),
                                "issuedOn": day("issuedOn", related), "signedOn": day("signedOn", related)}
    return result


def store_appeal(source: str, data) -> dict:
    """POST /documents/appeal: источник дополняет направленную версию сведениями для подачи жалобы."""
    if not isinstance(data, dict):
        raise invalid("invalid_json")
    appeal = clean_appeal(data.get("appeal"))
    issued = data.get("issuedOn")
    if issued is not None and _day(issued) is None:
        raise invalid("bad_appeal")
    with transaction.atomic():
        document = (
            Document.objects.select_for_update()
            .filter(
                inspection__source=source,
                inspection__recipient_id=data.get("recipient") if isinstance(data.get("recipient"), str) else "",
                inspection__source_case_id=str(data.get("caseId") or ""),
                source_document_id=str(data.get("documentId") or ""),
                version=data.get("version") if isinstance(data.get("version"), int) else 0,
            )
            .first()
        )
        if document is None:
            raise not_found()
        document.appeal = appeal
        if issued is not None:
            document.issued_on = _day(issued)
        document.save(update_fields=["appeal", "issued_on"])
    return {"documentId": str(document.id)}


# --- Обжалуемый документ


def _known_on(document: Document) -> date | None:
    """Дата ознакомления: из профконтроля, иначе — отметка об ознакомлении с этой версией в кабинете."""
    known = _day((document.appeal or {}).get("knownOn"))
    if known is not None:
        return known
    try:
        return document.receipt.at.astimezone(_zone()).date()
    except Acknowledgement.DoesNotExist:
        return None


def deadline_of(document: Document) -> date | None:
    known = _known_on(document)
    return workdays.add_months(known, catalog.COMPLAINT_MONTHS) if known else None


def _issued_on(document: Document) -> date:
    return document.issued_on or document.sent_at.astimezone(_zone()).date()


def _eligible(document: Document) -> bool:
    return document.inspection.source == "prof" and document.kind in catalog.COMPLAINT_KINDS


def _related_act(document: Document) -> dict | None:
    if document.kind != "prescription":
        return None
    related = (document.appeal or {}).get("relatedAct")
    if related:
        return related
    act = (
        Document.objects.filter(inspection=document.inspection, kind="result-act").order_by("-version").first()
    )
    if act is None:
        return None
    signed = (act.appeal or {}).get("signedOn")
    return {"number": act.number, "issuedOn": _issued_on(act).isoformat(), "signedOn": signed}


def points_of(document: Document, lang: str) -> list[dict]:
    """Пункты, которые можно оспорить: у акта — девять его пунктов и выявленные нарушения,
    у предписания — пункты нарушений этой версии."""
    appeal = document.appeal or {}

    def row(kind: str, prefix: str, item: dict, number: str) -> dict:
        return {"id": f"{prefix}:{item['id']}", "kind": kind, "number": number,
                "title": _lang_text(item, "title", lang), "detail": _lang_text(item, "detail", lang),
                "code": item.get("code") or ""}

    if document.kind == "result-act":
        points = [
            {"id": f"act:{n}", "kind": "act-point", "number": str(n), "title": title, "detail": "", "code": ""}
            for n, title in enumerate(catalog.ACT_POINTS[lang], start=1)
        ]
        for n, item in enumerate(appeal.get("violations") or [], start=1):
            points.append(row("violation", "violation", item, item.get("number") or str(n)))
        return points
    described = {item["id"]: item for item in appeal.get("points") or []}
    points = []
    for n, point in enumerate(document.points, start=1):
        item = described.get(point["id"]) or {"id": point["id"], "title": "", "detail": point["text"]}
        points.append(row("prescription-point", "prescription", {**item, "id": point["id"]},
                          item.get("number") or str(n)))
    if not points:
        # Предписание ещё без действия «по пунктам»: пункты известны только из сведений для жалобы
        for n, item in enumerate(appeal.get("points") or [], start=1):
            points.append(row("prescription-point", "prescription", item, item.get("number") or str(n)))
    return points


def _is_latest(document: Document) -> bool:
    return not Document.objects.filter(
        inspection=document.inspection, source_document_id=document.source_document_id,
        version__gt=document.version,
    ).exists()


def document_complaint_json(document: Document, lang: str, latest: bool) -> dict | None:
    """Блок complaint документа в реестре кабинета."""
    if not _eligible(document):
        return None
    known, deadline = _known_on(document), deadline_of(document)
    related = _related_act(document)
    return {
        "knownOn": known.isoformat() if known else None,
        "deadline": deadline.isoformat() if deadline else None,
        "available": bool(latest and deadline and deadline >= _today()),
        "relatedAct": {"number": related["number"], "issuedOn": related.get("issuedOn")} if related else None,
        "points": points_of(document, lang),
    }


def target_json(document: Document, lang: str) -> dict:
    inspection = document.inspection
    deadline = deadline_of(document)
    related = _related_act(document)
    return {
        "kind": document.kind,
        "title": document.title(lang),
        "number": document.number,
        "issuedOn": _issued_on(document).isoformat(),
        "deadline": deadline.isoformat() if deadline else None,
        "documentId": str(document.id),
        "version": document.version,
        "caseId": str(inspection.id),
        "caseNumber": inspection.number,
        "issuer": inspection.issuer,
        "relatedAct": {"number": related["number"], "issuedOn": related.get("issuedOn")} if related else None,
    }


# --- Реестр жалоб


def _file_json(item: ComplaintFile) -> dict:
    return {"id": str(item.id), "filename": item.filename, "size": item.size}


def draft_json(complaint: Complaint, lang: str) -> dict:
    return {
        "id": str(complaint.id),
        "revision": complaint.revision,
        "documentId": str(complaint.document_id),
        "lang": complaint.lang,
        "postalAddress": complaint.postal_address,
        "leader": complaint.leader,
        "leaderPosition": complaint.leader_position,
        "other": complaint.other,
        "updatedAt": _stamp(complaint.updated_at),
        "target": target_json(complaint.document, lang),
        "grounds": [
            {"id": str(g.id), "pointId": g.point_id, "circumstances": g.circumstances,
             "files": [_file_json(f) for f in g.files.all()]}
            for g in complaint.grounds.all()
        ],
    }


def _review_case(complaint: Complaint) -> Inspection | None:
    if not complaint.external_id:
        return None
    return Inspection.objects.filter(
        recipient_id=complaint.recipient_id, source="objections", source_case_id=complaint.external_id
    ).first()


def _state(complaint: Complaint, review: Inspection | None) -> str:
    if review is not None and Document.objects.filter(inspection=review, kind=catalog.FINAL_ANSWER).exists():
        return "finalReceived"
    return "reviewing" if complaint.registered_on else "filed"


def submitted_json(complaint: Complaint, lang: str) -> dict:
    content = complaint.content
    review = _review_case(complaint)
    # Реквизиты обжалуемой версии — как в подписанной жалобе; название документа — на языке интерфейса
    target = {**content["target"], "title": complaint.document.title(lang)}
    return {
        "id": str(complaint.id),
        "number": complaint.number,
        "submittedAt": _stamp(complaint.submitted_at),
        "registeredOn": complaint.registered_on.isoformat() if complaint.registered_on else None,
        "dueOn": complaint.due_on.isoformat() if complaint.due_on else None,
        "status": _state(complaint, review),
        "reviewCaseId": str(review.id) if review else None,
        "lang": content["lang"],
        "target": target,
        "applicant": content["applicant"],
        "postalAddress": content["postalAddress"],
        "leader": content["leader"],
        "leaderPosition": content["leaderPosition"],
        "other": content["other"],
        "grounds": content["grounds"],
        "signature": {"actor": complaint.signed_by_name, "at": _stamp(complaint.signed_at)},
    }


def _own(recipient_id: str):
    return (
        Complaint.objects.filter(recipient_id=recipient_id)
        .select_related("document__inspection")
        .prefetch_related("grounds__files")
    )


def registry_json(recipient_id: str, lang: str) -> dict:
    drafts, submitted = [], []
    for complaint in _own(recipient_id):
        if complaint.status == ComplaintStatus.DRAFT:
            drafts.append(draft_json(complaint, lang))
        else:
            submitted.append(submitted_json(complaint, lang))
    return {"drafts": drafts, "submitted": submitted}


def linked_cases(recipient_id: str) -> dict[str, str]:
    """source_case_id дела «Возражений» → id жалобы, по которой оно ведётся."""
    rows = Complaint.objects.filter(recipient_id=recipient_id, status=ComplaintStatus.SUBMITTED).exclude(
        external_id=""
    )
    return {row.external_id: str(row.id) for row in rows}


def owned_file(recipient_id: str, file_id) -> ComplaintFile:
    item = ComplaintFile.objects.filter(pk=file_id, ground__complaint__recipient_id=recipient_id).first()
    if item is None:
        raise not_found()
    return item


def owned_submitted(recipient_id: str, complaint_id) -> Complaint:
    complaint = Complaint.objects.filter(
        pk=complaint_id, recipient_id=recipient_id, status=ComplaintStatus.SUBMITTED
    ).first()
    if complaint is None:
        raise not_found()
    return complaint


# --- Черновик и подача


def _payload(raw) -> dict:
    try:
        data = json.loads(raw) if isinstance(raw, str) else None
    except ValueError:
        data = None
    if not isinstance(data, dict):
        raise invalid("invalid_fields")
    try:
        complaint_id = uuid.UUID(str(data.get("id")))
    except ValueError as exc:
        raise invalid("invalid_fields") from exc

    def text(key: str, limit: int) -> str:
        value = data.get(key, "")
        if not isinstance(value, str) or len(value) > limit:
            raise invalid("invalid_fields")
        return value.strip()

    grounds = data.get("grounds")
    revision = data.get("revision", 0)
    if (not isinstance(grounds, list) or not 0 < len(grounds) <= GROUNDS_MAX
            or not isinstance(revision, int) or isinstance(revision, bool)):
        raise invalid("invalid_fields")
    cleaned = []
    for ground in grounds:
        try:
            ground_id = uuid.UUID(str(ground.get("id"))) if isinstance(ground, dict) else None
        except ValueError:
            ground_id = None
        point = ground.get("pointId", "") if isinstance(ground, dict) else None
        circumstances = ground.get("circumstances", "") if isinstance(ground, dict) else None
        keep = ground.get("keep", []) if isinstance(ground, dict) else None
        if (ground_id is None or not isinstance(point, str) or len(point) > 200
                or not isinstance(circumstances, str) or len(circumstances) > TEXT_LIMIT
                or not isinstance(keep, list) or not all(isinstance(k, str) for k in keep)):
            raise invalid("invalid_fields")
        cleaned.append({"id": ground_id, "point_id": point, "circumstances": circumstances.strip(),
                        "keep": set(keep)})
    if len({g["id"] for g in cleaned}) != len(cleaned):
        raise invalid("invalid_fields")
    return {
        "id": complaint_id,
        "revision": revision,
        "lang": "kk" if data.get("lang") == "kk" else "ru",
        "postal_address": text("postalAddress", 400),
        "leader": text("leader", 200),
        "leader_position": text("leaderPosition", 200),
        "other": text("other", TEXT_LIMIT),
        "grounds": cleaned,
    }


def _new_files(files, ground_id) -> list[tuple[str, bytes]]:
    result = []
    for upload in files.getlist(f"files:{ground_id}"):
        name = (upload.name or "").strip()[-255:]
        raw = upload.read()
        if not name or not 0 < len(raw) <= FILE_LIMIT:
            raise invalid("complaint_files")
        result.append((name, raw))
    return result


def _write(complaint: Complaint, data: dict, files) -> None:
    """Приводит черновик к присланной форме: поля, пункты, сохранённые (keep) и новые файлы."""
    for key in ("lang", "postal_address", "leader", "leader_position", "other"):
        setattr(complaint, key, data[key])
    existing = {g.id: g for g in complaint.grounds.all()} if complaint.pk and not complaint._state.adding else {}
    complaint.revision += 1
    complaint.save()
    wanted = {g["id"] for g in data["grounds"]}
    for ground_id, ground in existing.items():
        if ground_id not in wanted:
            ground.delete()
    count = total = 0
    for position, item in enumerate(data["grounds"]):
        ground = existing.get(item["id"]) or ComplaintGround(id=item["id"], complaint=complaint)
        ground.position, ground.point_id, ground.circumstances = position, item["point_id"], item["circumstances"]
        ground.save()
        kept = 0
        for saved in list(ground.files.all()) if item["id"] in existing else []:
            if str(saved.id) in item["keep"]:
                kept += 1
                count, total = count + 1, total + saved.size
            else:
                saved.delete()
        for offset, (name, raw) in enumerate(_new_files(files, item["id"])):
            stored = ComplaintFile(ground=ground, position=kept + offset, filename=name,
                                   sha256=hashlib.sha256(raw).hexdigest(), size=len(raw))
            stored.file.save("attachment", ContentFile(raw), save=False)
            stored.save()
            count, total = count + 1, total + len(raw)
    if count > FILES_MAX or total > FILES_TOTAL:
        raise invalid("complaint_files")


def _check(complaint: Complaint, points: list[dict]) -> None:
    """Обязательные данные перед подписанием (раздел 3.3 постановки)."""
    if not complaint.postal_address:
        raise invalid("complaint_address")
    if not complaint.leader:
        raise invalid("complaint_leader")
    if not complaint.leader_position:
        raise invalid("complaint_leader_position")
    known = {point["id"] for point in points}
    seen = set()
    for ground in complaint.grounds.all():
        if ground.point_id not in known or ground.point_id in seen:
            raise invalid("complaint_point")
        if not ground.circumstances:
            raise invalid("complaint_circumstances")
        # Документы, подтверждающие суть обращения, обязательны по каждому пункту (таблица 5 постановки;
        # «Возражения» без доказательств по пункту карточку не создают)
        if not ground.files.all():
            raise invalid("complaint_evidence")
        seen.add(ground.point_id)
    if not seen:
        raise invalid("complaint_point")


def _content(complaint: Complaint, recipient: SaqObject) -> dict:
    """Снимок подписываемой жалобы: реквизиты обжалуемой версии, заявитель, пункты с доводами и файлами."""
    document = complaint.document
    lang = complaint.lang
    points = {point["id"]: point for point in points_of(document, lang)}
    appeal = document.appeal or {}
    subject = appeal.get("subject") or {}
    related = _related_act(document)
    target = {**target_json(document, lang), "sourceCaseId": document.inspection.source_case_id,
              "sourceDocumentId": document.source_document_id, "signedOn": appeal.get("signedOn"),
              "pdfSha256": document.pdf_sha256}
    if related:
        target["relatedAct"] = related
    same = bool(subject.get("id")) and subject.get("id") == recipient.id
    return {
        "lang": lang,
        "target": target,
        "applicant": {"id": recipient.id, "idType": recipient.id_type, "name": recipient.name},
        "subject": {
            "id": subject.get("id") or "", "name": _lang_text(subject, "name", lang),
            "location": _lang_text(subject, "location", lang), "isApplicant": same,
        },
        "location": (_lang_text(subject, "location", lang) if same else "") or recipient.region,
        "postalAddress": complaint.postal_address,
        "leader": complaint.leader,
        "leaderPosition": complaint.leader_position,
        "other": complaint.other,
        "grounds": [
            {"point": points[g.point_id], "circumstances": g.circumstances,
             "attachments": [_file_json(f) for f in g.files.all()]}
            for g in complaint.grounds.all()
        ],
    }


def _b64(field) -> str:
    with field.open("rb") as handle:
        return base64.b64encode(handle.read()).decode("ascii")


def _packet(complaint: Complaint, pdf: bytes) -> dict:
    """Пакет для «Возражений» (POST /appeals/): таблицы 16–19 постановки."""
    content = complaint.content
    target, applicant, subject = content["target"], content["applicant"], content["subject"]
    document = complaint.document
    prescription = target["kind"] == "prescription"
    related = target.get("relatedAct") or {}
    same = subject["isApplicant"]
    files = {str(f.id): f for g in complaint.grounds.all() for f in g.files.all()}
    doc_name = f"{document.title('ru')} № {document.number}.pdf".replace("/", "-")
    return {
        "external_id": str(complaint.id),
        "appeal": {
            "kind": "decision_complaint",
            "subkind": "prescription_preventive" if prescription else "preventive_control_act",
            "language": content["lang"],
            "applicant_name": applicant["name"],
            "applicant_id_type": applicant["idType"],
            "applicant_bin": applicant["id"],
            "applicant_is_audit_object": same,
            "audit_object_name": applicant["name"] if same else subject["name"],
            "audit_object_bin": applicant["id"] if same else subject["id"],
            "location": content["location"],
            "authority": target["issuer"],
            "channel": "saq",
            "notice_number": target["number"],
            "notice_date": target["issuedOn"],
            "related_document_number": related.get("number") if prescription else target["number"],
            "related_document_date": (
                (related.get("signedOn") or related.get("issuedOn")) if prescription
                else (target.get("signedOn") or target["issuedOn"])
            ),
        },
        "points": [
            {
                # Нарушение из результатов акта относится к его пункту 6: номер «6.N» не совпадёт с пунктом акта
                "number": (f"6.{ground['point']['number']}" if ground["point"]["kind"] == "violation"
                           else ground["point"]["number"]),
                "description": ground["point"]["title"] or ground["point"]["detail"],
                "applicant_argument": ground["circumstances"],
                "files": [
                    {"name": a["filename"], "content_base64": _b64(files[a["id"]].file), "mime": ""}
                    for a in ground["attachments"]
                ],
            }
            for ground in content["grounds"]
        ],
        "requirement_files": [
            {"name": "Жалоба.pdf", "content_base64": base64.b64encode(pdf).decode("ascii"),
             "mime": "application/pdf"},
            {"name": doc_name, "content_base64": _b64(document.pdf), "mime": "application/pdf"},
        ],
        "complaint": {**content, "signature": {
            "actor": complaint.signed_by_name, "actorId": complaint.signed_by_id,
            "at": _stamp(complaint.signed_at), "reference": complaint.signature,
        }},
    }


def save(recipient: SaqObject, document_id, actor, raw_payload, files, *, submit: bool, lang: str) -> dict:
    """Сохраняет черновик жалобы по версии документа; submit — подписывает и передаёт в «Возражения».
    Жалоба становится поданной только после подтверждённого приёма: при сбое остаётся черновик."""
    data = _payload(raw_payload)
    with transaction.atomic():
        document = (
            Document.objects.select_for_update().select_related("inspection")
            .filter(pk=document_id, inspection__recipient_id=recipient.id).first()
        )
        if document is None:
            raise not_found()
        prior = Complaint.objects.filter(pk=data["id"]).first()
        if prior is not None and (prior.recipient_id != recipient.id or prior.document_id != document.id):
            raise not_found()
        if prior is not None and prior.status == ComplaintStatus.SUBMITTED:
            if submit:
                return {"complaint": submitted_json(prior, lang)}  # повтор подписания того же пакета
            raise Problem(status.HTTP_409_CONFLICT, "already_submitted")
        draft = Complaint.objects.filter(document=document, status=ComplaintStatus.DRAFT).first()
        if not _eligible(document):
            raise invalid("complaint_unavailable")
        deadline = deadline_of(document)
        expired = deadline is None or deadline < _today()
        if draft is None:
            # Новая форма открывается только по актуальной версии и в пределах срока
            if expired or not _is_latest(document):
                raise Problem(status.HTTP_409_CONFLICT, "complaint_deadline" if deadline else "complaint_unavailable")
            draft = Complaint(id=data["id"], recipient=recipient, document=document)
        elif draft.id != data["id"] or draft.revision != data["revision"]:
            raise Problem(status.HTTP_409_CONFLICT, "draft_conflict")
        if submit and expired:
            raise Problem(status.HTTP_409_CONFLICT, "complaint_deadline")
        _write(draft, data, files)
        draft = _own(recipient.id).get(pk=draft.pk)
        if not submit:
            AuditLogger.business(action="cabinet.complaint.draft_saved", outcome="success", object=draft,
                                 related=document)
            return {"draft": draft_json(draft, lang)}

        _check(draft, points_of(document, draft.lang))
        content = _content(draft, recipient)
        digest = hashlib.sha256(json.dumps(content, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
        now = timezone.now()
        draft.content, draft.digest = content, digest
        # shortcut: проверки сертификата НУЦ РК в SAQ пока нет (как в saq-approvals) — фиксируются
        # подписант, время и отпечаток подписанного содержания
        draft.signature = f"stub:{actor.id}:{digest[:16]}"
        draft.signed_by_id, draft.signed_by_name, draft.signed_at = actor.id, actor.name, now
        pdf = complaint_pdf.build(content, signer=actor.name, signed_at=now.astimezone(_zone()))
        accepted = objections.submit(_packet(draft, pdf))
        draft.original.save("original.pdf", ContentFile(pdf), save=False)
        draft.status = ComplaintStatus.SUBMITTED
        draft.submitted_at = now
        draft.external_id = accepted["id"]
        draft.number = accepted["number"]
        draft.filed_on = draft.registered_on = accepted["registered_on"]
        draft.due_on = accepted["due_on"]
        draft.save()
        AuditLogger.business(action="cabinet.complaint.submitted", outcome="success", object=draft,
                             related=document)
        return {"complaint": submitted_json(draft, lang)}
