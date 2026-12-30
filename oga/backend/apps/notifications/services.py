from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.cabinet import catalog

from .client import enabled, validate_target
from .models import OutgoingNotification

SENDER = "SAQ · Кабинет ОГА"

# Призыв к действию в уведомлении о новом документе — по ожидаемому от объекта действию
CALL = {
    "": {"ru": "Ознакомьтесь с документом в Кабинете ОГА.", "kk": "МАО кабинетінде құжатпен танысыңыз."},
    "points": {
        "ru": "Ознакомьтесь с документом и направьте ответ по пунктам в Кабинете ОГА.",
        "kk": "Құжатпен танысып, МАО кабинетінде тармақтар бойынша жауап жіберіңіз.",
    },
    "reply": {
        "ru": "Ознакомьтесь с запросом и направьте ответ в Кабинете ОГА.",
        "kk": "Сұрау салумен танысып, МАО кабинетінде жауап жіберіңіз.",
    },
    "decision": {
        "ru": "Ознакомьтесь с документом и примите решение в Кабинете ОГА.",
        "kk": "Құжатпен танысып, МАО кабинетінде шешім қабылдаңыз.",
    },
}
CATEGORY = {"": "familiarization", "points": "execution", "reply": "execution", "decision": "review"}


def enqueue(payload: dict) -> OutgoingNotification:
    """Вызывать внутри transaction.atomic() бизнес-операции: событие уходит, только если она зафиксирована."""
    if not transaction.get_connection().in_atomic_block:
        raise RuntimeError("enqueue must run inside transaction.atomic()")
    return OutgoingNotification.objects.create(payload=payload)


def document_link(document) -> str:
    """Страница документа в кабинете; документ Апелляционной комиссии по жалобе, поданной из кабинета, —
    карточка этой жалобы (там отвечают на запрос и направляют замечания)."""
    base = settings.APP_BASE_URL.rstrip("/")
    inspection = document.inspection
    if inspection.source == "objections":
        from apps.cabinet.models import Complaint, ComplaintStatus

        complaint = Complaint.objects.filter(
            recipient_id=inspection.recipient_id, status=ComplaintStatus.SUBMITTED,
            external_id=inspection.source_case_id,
        ).first()
        if complaint is not None:
            return f"{base}/complaints/{complaint.id}"
    return f"{base}/checks/{document.inspection_id}?document={document.id}"


def _context(document) -> dict:
    inspection = document.inspection
    name = catalog.SOURCES[inspection.source]["name"]
    title = {lang: document.title(lang) for lang in ("ru", "kk")}
    version = (
        {"ru": f", версия {document.version}", "kk": f", {document.version}-нұсқа"}
        if document.version > 1 else {"ru": "", "kk": ""}
    )
    deadline = document.action_deadline.strftime("%d.%m.%Y") if document.action_deadline else ""
    return {"inspection": inspection, "name": name, "title": title, "version": version, "deadline": deadline}


def _recommendation(document, event_type: str, key: str, title: dict, message: dict, target: str, at):
    """События рекомендации ДАВГА (постановка 28.12.2026, табл. 32)."""
    validate_target(target)
    return enqueue(
        {
            "event_id": f"{event_type}:{key}",
            "event_type": event_type,
            "recipient_bin": document.inspection.recipient_id,
            "category": "execution",
            "sender": SENDER,
            "title": title,
            "message": message,
            "target_url": target,
            "occurred_at": at.isoformat(),
        }
    )


def _recommendation_received(document):
    number = document.inspection.number
    deadline = document.action_deadline.strftime("%d.%m.%Y") if document.action_deadline else "—"
    target = settings.APP_BASE_URL.rstrip("/") + "/inbox?filter=reply"
    if document.rework:
        reason = document.body.strip().rstrip(".") or "—"
        return _recommendation(
            document, "oga.recommendation.returned", str(document.id),
            {"ru": "Исполнение рекомендации возвращено на доработку",
             "kk": "Ұсынымның орындалуы пысықтауға қайтарылды"},
            {"ru": f"Исполнение рекомендации возвращено на доработку. Причина: {reason}. Новый срок — {deadline}.",
             "kk": f"Ұсынымның орындалуы пысықтауға қайтарылды. Себебі: {reason}. Жаңа мерзімі — {deadline}."},
            target, document.sent_at,
        )
    return _recommendation(
        document, "oga.recommendation.sent", str(document.id),
        {"ru": "Направлена рекомендация", "kk": "Ұсыным жіберілді"},
        {"ru": f"В ваш кабинет направлена рекомендация по обращению № {number}. Срок исполнения — {deadline}.",
         "kk": f"Сіздің кабинетіңізге № {number} өтініш бойынша ұсыным жіберілді. Орындау мерзімі — {deadline}."},
        target, document.sent_at,
    )


def enqueue_recommendation_executed(document) -> OutgoingNotification | None:
    if not enabled():
        return None
    number = document.inspection.number
    return _recommendation(
        document, "oga.recommendation.executed", str(document.id),
        {"ru": "Исполнение рекомендации принято", "kk": "Ұсынымның орындалуы қабылданды"},
        {"ru": f"Исполнение рекомендации по обращению № {number} принято.",
         "kk": f"№ {number} өтініш бойынша ұсынымның орындалуы қабылданды."},
        f"{settings.APP_BASE_URL.rstrip('/')}/inbox?document={document.id}", timezone.now(),
    )


def enqueue_document_received(document) -> OutgoingNotification | None:
    """«Поступил документ» объекту по БИН/ИИН. Без SAQ_NOTIFICATIONS_URL уведомления выключены."""
    if not enabled():
        return None
    # Исполнения ждут: у завершённой рекомендации, дошедшей позже, — обычное «Поступил документ»
    if document.inspection.source == "objections" and document.kind == catalog.RECOMMENDATION and document.action_type:
        return _recommendation_received(document)
    link = document_link(document)
    validate_target(link)
    c = _context(document)
    action = document.action_type
    term = {"ru": f" Срок ответа — {c['deadline']}.", "kk": f" Жауап беру мерзімі — {c['deadline']}."} \
        if c["deadline"] else {"ru": "", "kk": ""}
    return enqueue(
        {
            "event_id": f"oga.document:{document.id}",
            "event_type": "oga.document.received",
            "recipient_bin": c["inspection"].recipient_id,
            "category": CATEGORY[action],
            "sender": SENDER,
            "title": {
                "ru": f"Поступил документ: {c['title']['ru']}"[:200],
                "kk": f"Құжат келіп түсті: {c['title']['kk']}"[:200],
            },
            "message": {
                "ru": f"{c['name']['ru']}. № {c['inspection'].number}. {c['title']['ru']} № {document.number}"
                f"{c['version']['ru']}. {CALL[action]['ru']}{term['ru']}",
                "kk": f"{c['name']['kk']}. № {c['inspection'].number}. {c['title']['kk']} № {document.number}"
                f"{c['version']['kk']}. {CALL[action]['kk']}{term['kk']}",
            },
            "target_url": link,
            "occurred_at": document.sent_at.isoformat(),
        }
    )


def enqueue_reply_returned(reply) -> OutgoingNotification | None:
    """Источник вернул ответ объекта на доработку: объект видит причину и отвечает повторно."""
    if not enabled():
        return None
    document = reply.document
    link = document_link(document)
    validate_target(link)
    c = _context(document)
    return enqueue(
        {
            "event_id": f"oga.reply.returned:{reply.id}",
            "event_type": "oga.reply.returned",
            "recipient_bin": c["inspection"].recipient_id,
            "category": "revision",
            "sender": SENDER,
            "title": {
                "ru": f"Ответ возвращён на доработку: {c['title']['ru']}"[:200],
                "kk": f"Жауап пысықтауға қайтарылды: {c['title']['kk']}"[:200],
            },
            "message": {
                "ru": f"{c['name']['ru']}. № {c['inspection'].number}. {c['title']['ru']} № {document.number}. "
                f"Причина: {reply.review_reason} Направьте исправленный ответ в Кабинете ОГА.",
                "kk": f"{c['name']['kk']}. № {c['inspection'].number}. {c['title']['kk']} № {document.number}. "
                f"Себебі: {reply.review_reason} Түзетілген жауапты МАО кабинетінде жіберіңіз.",
            },
            "target_url": link,
            "occurred_at": reply.reviewed_at.isoformat(),
        }
    )
