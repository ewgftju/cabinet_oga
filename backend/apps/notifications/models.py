import uuid

from django.db import models
from django.utils import timezone


class OutgoingNotification(models.Model):
    """Outbox для saq-notifications: запись создаётся в транзакции бизнес-операции, доставляет воркер."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    payload = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)
    sent_at = models.DateTimeField(null=True, blank=True)
    attempts = models.PositiveIntegerField(default=0)
    next_attempt_at = models.DateTimeField(default=timezone.now)
    failed = models.BooleanField(default=False)
    last_error = models.CharField(max_length=80, blank=True)

    class Meta:
        verbose_name = "исходящее уведомление"
        verbose_name_plural = "исходящие уведомления"
        indexes = [models.Index(fields=["sent_at", "failed", "next_attempt_at"], name="oga_outbox_pending")]

    def __str__(self) -> str:
        return str(self.payload.get("event_id", self.pk))
