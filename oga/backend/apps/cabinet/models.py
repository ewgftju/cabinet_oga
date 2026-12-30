import uuid

from django.db import models

from apps.directory.models import SaqObject

from . import catalog


def _pdf_path(instance, filename):
    return f"prints/{instance.inspection_id}/{uuid.uuid4().hex}.pdf"


def _attachment_path(instance, filename):
    return f"replies/{instance.reply.document_id}/{uuid.uuid4().hex}"


def _document_attachment_path(instance, filename):
    return f"prints/{instance.document.inspection_id}/attachments/{uuid.uuid4().hex}"


def _complaint_file_path(instance, filename):
    return f"complaints/{instance.ground.complaint_id}/{uuid.uuid4().hex}"


def _complaint_original_path(instance, filename):
    return f"complaints/{instance.id}/original-{uuid.uuid4().hex}.html"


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
    # False — объекту направлен запрос по чужому обращению: рассмотрение обращения он не видит
    applicant = models.BooleanField(default=True)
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
    # Рекомендация ДАВГА: версия - письмо о возврате исполнения на доработку; дата, когда исполнение принято
    rework = models.BooleanField(default=False)
    executed_on = models.DateField(null=True, blank=True)
    # Дата документа (акта, предписания) и текст запроса или проекта решения — если их передал источник
    issued_on = models.DateField(null=True, blank=True)
    body = models.TextField(blank=True)
    # Сведения для подачи жалобы (профконтроль): дата ознакомления, пункты, нарушения, связанный акт, субъект.
    # В реквизиты версии не входят: источник может дополнить их позже (POST /documents/appeal)
    appeal = models.JSONField(default=dict, blank=True)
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


class DocumentAttachment(models.Model):
    """Приложение к направленной версии документа (файлы к запросу Апелляционной комиссии): источник досылает
    его после доставки версии (POST /documents/attachments), source_id — его идентификатор у источника."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    document = models.ForeignKey(Document, on_delete=models.PROTECT, related_name="attachments")
    source_id = models.CharField(max_length=160)
    filename = models.CharField(max_length=255)
    file = models.FileField(upload_to=_document_attachment_path, max_length=255)
    sha256 = models.CharField(max_length=64)
    size = models.PositiveIntegerField()
    received_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "приложение к документу"
        verbose_name_plural = "приложения к документам"
        ordering = ["document", "received_at", "filename"]
        constraints = [
            models.UniqueConstraint(fields=["document", "source_id"], name="unique_document_attachment"),
        ]

    def __str__(self) -> str:
        return self.filename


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


class Opening(models.Model):
    """Открытие документа представителем — журнал, не отметка: каждое открытие отдельной записью. Источник видит,
    что объект открывал документ, даже если ознакомление не подтвердил."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    document = models.ForeignKey(Document, on_delete=models.PROTECT, related_name="openings")
    actor_id = models.CharField(max_length=255)
    actor_name = models.CharField(max_length=255)
    at = models.DateTimeField()

    class Meta:
        verbose_name = "открытие документа"
        verbose_name_plural = "открытия документов"
        ordering = ["at"]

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
    # Запрос по пункту предписания: decision = remove_point | extend_deadline, для продления — желаемый срок
    requested_deadline = models.DateField(null=True, blank=True)
    # ЭЦП представителя (ответ на запрос и замечания Апелляционной комиссии) и регистрация ответа в модуле
    signature = models.CharField(max_length=160, blank=True)
    registration_number = models.CharField(max_length=100, blank=True)
    registered_on = models.DateField(null=True, blank=True)
    # Руководитель объекта - в подпись письма Апелляционной комиссии (ответ на запрос, замечания к проекту решения)
    leader = models.CharField(max_length=200, blank=True)
    leader_position = models.CharField(max_length=200, blank=True)
    # Результат исполнения рекомендации (catalog.EXECUTION_RESULTS)
    execution_result = models.CharField(max_length=24, blank=True)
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


class ComplaintStatus(models.TextChoices):
    DRAFT = "draft", "Черновик"
    SUBMITTED = "submitted", "Направлена"


class Complaint(models.Model):
    """Жалоба объекта в Апелляционную комиссию на акт о результатах или предписание профконтроля.
    Черновик привязан к версии документа; при подписании содержание фиксируется в content и уходит
    в модуль «Возражения», который возвращает номер, дату, а после регистрации — срок рассмотрения."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    recipient = models.ForeignKey(SaqObject, on_delete=models.PROTECT, related_name="complaints")
    document = models.ForeignKey(Document, on_delete=models.PROTECT, related_name="complaints")
    status = models.CharField(max_length=16, choices=ComplaintStatus.choices, default=ComplaintStatus.DRAFT)
    revision = models.PositiveIntegerField(default=0)
    lang = models.CharField(max_length=2, default="ru")
    postal_address = models.CharField(max_length=400, blank=True)
    leader = models.CharField(max_length=200, blank=True)
    leader_position = models.CharField(max_length=200, blank=True)
    other = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    # Подписание: неизменяемый снимок жалобы, подписант и подписанный оригинал
    content = models.JSONField(default=dict, blank=True)
    digest = models.CharField(max_length=64, blank=True)
    signature = models.CharField(max_length=160, blank=True)
    signed_by_id = models.CharField(max_length=255, blank=True)
    signed_by_name = models.CharField(max_length=255, blank=True)
    signed_at = models.DateTimeField(null=True, blank=True)
    original = models.FileField(upload_to=_complaint_original_path, max_length=255, blank=True)
    # Приём и регистрация в «Возражениях»
    submitted_at = models.DateTimeField(null=True, blank=True)
    external_id = models.CharField(max_length=160, blank=True)
    number = models.CharField(max_length=100, blank=True)
    filed_on = models.DateField(null=True, blank=True)
    registered_on = models.DateField(null=True, blank=True)
    due_on = models.DateField(null=True, blank=True)

    class Meta:
        verbose_name = "жалоба"
        verbose_name_plural = "жалобы"
        ordering = ["-updated_at"]
        constraints = [
            models.UniqueConstraint(fields=["document"], condition=models.Q(status="draft"),
                                    name="unique_complaint_draft"),
        ]

    def __str__(self) -> str:
        return f"Жалоба {self.number or self.id} · {self.recipient_id}"


class ComplaintGround(models.Model):
    """Оспариваемый пункт обжалуемого документа: довод заявителя и подтверждающие файлы."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    complaint = models.ForeignKey(Complaint, on_delete=models.CASCADE, related_name="grounds")
    position = models.PositiveSmallIntegerField()
    point_id = models.CharField(max_length=200, blank=True)
    circumstances = models.TextField(blank=True)

    class Meta:
        ordering = ["complaint", "position"]

    def __str__(self) -> str:
        return f"{self.complaint_id} · {self.point_id}"


class ComplaintFile(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ground = models.ForeignKey(ComplaintGround, on_delete=models.CASCADE, related_name="files")
    position = models.PositiveSmallIntegerField()
    filename = models.CharField(max_length=255)
    file = models.FileField(upload_to=_complaint_file_path, max_length=255)
    sha256 = models.CharField(max_length=64)
    size = models.PositiveIntegerField()

    class Meta:
        ordering = ["ground", "position"]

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
