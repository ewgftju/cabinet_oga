import uuid

from django.db import models
from django.utils import timezone


class AuditEvent(models.Model):
    """Только скалярные метаданные, без тел запросов и персональных данных форм. Без FK: запись не ждёт
    транзакций бизнес-объектов и переживает их удаление."""

    class Kind(models.TextChoices):
        HTTP = "http", "HTTP"
        BUSINESS = "business", "Бизнес-действие"

    class Outcome(models.TextChoices):
        SUCCESS = "success", "Успех"
        FAILURE = "failure", "Ошибка"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    occurred_at = models.DateTimeField(default=timezone.now)
    recorded_at = models.DateTimeField(auto_now_add=True)
    kind = models.CharField(max_length=16, choices=Kind.choices)
    action = models.CharField(max_length=160)
    outcome = models.CharField(max_length=16, choices=Outcome.choices)
    request_id = models.UUIDField(null=True, blank=True)
    actor_id = models.CharField(max_length=128, blank=True)
    object_type = models.CharField(max_length=128, blank=True)
    object_id = models.CharField(max_length=128, blank=True)
    related_type = models.CharField(max_length=128, blank=True)
    related_id = models.CharField(max_length=128, blank=True)
    method = models.CharField(max_length=16, blank=True)
    path = models.CharField(max_length=2048, blank=True)
    status_code = models.PositiveSmallIntegerField(null=True, blank=True)
    duration_ms = models.PositiveBigIntegerField(default=0)
    error_type = models.CharField(max_length=160, blank=True)

    class Meta:
        verbose_name = "событие аудита"
        verbose_name_plural = "журнал аудита"
        ordering = ["-occurred_at", "-id"]
        indexes = [
            models.Index(fields=["request_id"], name="audit_request_idx"),
            models.Index(fields=["kind", "-occurred_at"], name="audit_kind_time_idx"),
            models.Index(fields=["actor_id", "-occurred_at"], name="audit_actor_time_idx"),
            models.Index(fields=["object_type", "object_id", "-occurred_at"], name="audit_object_time_idx"),
            models.Index(fields=["action", "-occurred_at"], name="audit_action_time_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.occurred_at:%Y-%m-%d %H:%M:%S} {self.action} {self.outcome}"
