import uuid

from django.db import models

from apps.directory.models import SaqObject

from . import catalog


def _pdf_path(instance, filename):
    return f"prints/{instance.inspection_id}/{uuid.uuid4().hex}.pdf"


def _attachment_path(instance, filename):
    return f"replies/{instance.reply.document_id}/{uuid.uuid4().hex}"


class Inspection(models.Model):
    """Дело адресата: проверка, мероприятие или обращение. Ключ — модуль-источник, ID дела в нём и БИН/ИИН
    получателя. Сектор и категория фиксируются при первой доставке: историческое дело остаётся в своём
    направлении после смены карточки объекта."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    recipient = models.ForeignKey(SaqObject, on_delete=models.PROTECT, related_name="inspections")
    source = models.CharField(max_length=16, choices=catalog.source_choices())
    source_case_id = models.CharField(max_length=160)
    revision = models.PositiveIntegerField()
    number = models.CharField(max_length=100)
    title = models.CharField(max_length=500)
    issuer = models.CharField(max_length=500)
    start = models.DateField()
    end = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=16, choices=catalog.ru(catalog.CASE_STATUSES))
    sector = models.CharField(max_length=16)
    category = models.CharField(max_length=8, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "дело"
        verbose_name_plural = "дела"
        ordering = ["-start", "-number"]
        constraints = [
            models.UniqueConstraint(fields=["recipient", "source", "source_case_id"], name="unique_case_per_recipient"),
        ]

    def __str__(self) -> str:
        return f"{self.number} · {self.recipient_id}"


class ActionType(models.TextChoices):
    NONE = "", "Только ознакомление"
    POINTS = "points", "Ответ по пунктам"
    REPLY = "reply", "Ответ на запрос"
    DECISION = "decision", "Решение по документу"


class Document(models.Model):
    """Направленная объекту версия печатной формы. Файл неизменяем: новая редакция — новая запись."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    inspection = models.ForeignKey(Inspection, on_delete=models.PROTECT, related_name="documents")
    source_document_id = models.CharField(max_length=160)
    version = models.PositiveIntegerField()
    kind = models.CharField(max_length=32)
    # Для вида «other» название передаёт источник
    custom_title = models.CharField(max_length=300, blank=True)
    custom_title_kk = models.CharField(max_length=300, blank=True)
    number = models.CharField(max_length=100)
    sent_at = models.DateTimeField()
    action_type = models.CharField(max_length=16, choices=ActionType.choices, blank=True)
    action_deadline = models.DateField(null=True, blank=True)
    # points: [{id, text, deadline}]; options: варианты решения; allow_refusal: можно ли отказать в ответе
    points = models.JSONField(default=list, blank=True)
    action_options = models.JSONField(default=list, blank=True)
    allow_refusal = models.BooleanField(default=False)
    pdf = models.FileField(upload_to=_pdf_path, max_length=255)
    pdf_sha256 = models.CharField(max_length=64)
    pdf_size = models.PositiveIntegerField()
    received_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "документ"
        verbose_name_plural = "документы"
        ordering = ["-sent_at", "-version"]
        constraints = [
            models.UniqueConstraint(
                fields=["inspection", "source_document_id", "version"], name="unique_document_version"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.kind} № {self.number} v{self.version}"

    def title(self, lang: str = "ru") -> str:
        if self.custom_title:
            return (self.custom_title_kk if lang == "kk" and self.custom_title_kk else self.custom_title)
        return catalog.document_title(self.inspection.source, self.kind, lang) or self.kind


class Acknowledgement(models.Model):
    """Одна отметка на версию документа: документ уже принадлежит одному объекту, значит и на объект."""

    document = models.OneToOneField(Document, on_delete=models.PROTECT, primary_key=True, related_name="receipt")
    actor_id = models.CharField(max_length=255)
    actor_name = models.CharField(max_length=255)
    at = models.DateTimeField()

    class Meta:
        verbose_name = "отметка об ознакомлении"
        verbose_name_plural = "отметки об ознакомлении"

    def __str__(self) -> str:
        return f"{self.document} · {self.actor_name}"


class ReplyStatus(models.TextChoices):
    SUBMITTED = "submitted", "Направлен"
    ACCEPTED = "accepted", "Принят"
    RETURNED = "returned", "Возвращён на доработку"


class Reply(models.Model):
    """Ответ объекта по документу: по пункту (меры и дата исполнения), на запрос (ответ или отказ) или решение
    по документу (подписание, возражения, отказ). Источник принимает ответ или возвращает с причиной;
    после возврата объект отвечает повторно, история раундов сохраняется."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    document = models.ForeignKey(Document, on_delete=models.PROTECT, related_name="replies")
    request_id = models.CharField(max_length=100)
    actor_id = models.CharField(max_length=255)
    actor_name = models.CharField(max_length=255)
    at = models.DateTimeField()
    type = models.CharField(max_length=16, choices=[c for c in ActionType.choices if c[0]])
    point_id = models.CharField(max_length=80, blank=True)
    decision = models.CharField(max_length=32, blank=True)
    text = models.TextField(blank=True)
    completed_on = models.DateField(null=True, blank=True)
    fingerprint = models.CharField(max_length=64)
    status = models.CharField(max_length=16, choices=ReplyStatus.choices, default=ReplyStatus.SUBMITTED)
    review_reason = models.TextField(blank=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = "ответ объекта"
        verbose_name_plural = "ответы объектов"
        ordering = ["at"]
        constraints = [
            models.UniqueConstraint(fields=["document", "actor_id", "request_id"], name="unique_reply_request"),
        ]

    def __str__(self) -> str:
        return f"{self.document} · {self.type} {self.point_id or self.decision}"


class ReplyAttachment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reply = models.ForeignKey(Reply, on_delete=models.PROTECT, related_name="attachments")
    position = models.PositiveSmallIntegerField()
    filename = models.CharField(max_length=255)
    file = models.FileField(upload_to=_attachment_path, max_length=255)
    sha256 = models.CharField(max_length=64)
    size = models.PositiveIntegerField()

    class Meta:
        verbose_name = "вложение ответа"
        verbose_name_plural = "вложения ответов"
        ordering = ["reply", "position"]

    def __str__(self) -> str:
        return self.filename


class EventStream(models.Model):
    """Счётчик событий модуля. Блокировка строки выдаёт seq по порядку фиксации транзакций, поэтому источник,
    читающий по курсору, не пропустит событие из более поздней транзакции."""

    source = models.CharField(max_length=16, primary_key=True)
    last_seq = models.PositiveBigIntegerField(default=0)

    def __str__(self) -> str:
        return f"{self.source}: {self.last_seq}"


class SourceEvent(models.Model):
    """Событие для модуля-источника: отметка об ознакомлении или ответ объекта."""

    source = models.CharField(max_length=16)
    seq = models.PositiveBigIntegerField()
    type = models.CharField(max_length=32)
    payload = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "событие для источника"
        verbose_name_plural = "события для источников"
        ordering = ["source", "seq"]
        constraints = [models.UniqueConstraint(fields=["source", "seq"], name="unique_event_seq")]

    def __str__(self) -> str:
        return f"{self.source} #{self.seq} {self.type}"
