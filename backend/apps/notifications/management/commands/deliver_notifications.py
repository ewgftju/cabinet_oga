import time
from datetime import timedelta

import httpx
import requests
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.notifications import client
from apps.notifications.models import OutgoingNotification

MAX_ATTEMPTS = 20


def deliver_one() -> OutgoingNotification | None:
    """Одна запись outbox. SKIP LOCKED: несколько воркеров не берут одну строку."""
    with transaction.atomic():
        row = (
            OutgoingNotification.objects.select_for_update(skip_locked=True)
            .filter(sent_at__isnull=True, failed=False, next_attempt_at__lte=timezone.now())
            .order_by("created_at")
            .first()
        )
        if row is None:
            return None
        row.attempts += 1
        try:
            response = client.publish(row.payload)
            if response.status_code == 401:
                raise CommandError("saq-notifications отклонил служебный токен (HTTP 401)")
            if response.status_code in (200, 201):
                row.sent_at, row.last_error = timezone.now(), ""
            else:
                row.last_error = f"HTTP {response.status_code}"
                # Ошибки данных и конфликт требуют разбора, бесконечно не повторяем
                row.failed = response.status_code not in (408, 429) and response.status_code < 500
        except (httpx.RequestError, requests.RequestException):
            row.last_error = "transport_error"
        if row.sent_at is None:
            row.failed = row.failed or row.attempts >= MAX_ATTEMPTS
            row.next_attempt_at = timezone.now() + timedelta(seconds=min(3600, 2 ** min(row.attempts, 12)))
        row.save()
        return row


class Command(BaseCommand):
    help = "Доставляет outbox уведомлений в saq-notifications. Для нескольких воркеров нужен PostgreSQL."

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true", help="Отправить накопившееся и завершиться")

    def handle(self, *args, once: bool = False, **options):
        if not client.enabled():
            raise CommandError("SAQ_NOTIFICATIONS_URL не задан")
        client.validate_configuration()
        while True:
            row = deliver_one()
            if row is not None:
                self.stdout.write(f"event={row.pk} sent={row.sent_at is not None} failed={row.failed} "
                                  f"attempts={row.attempts} error={row.last_error}")
                continue
            if once:
                return
            time.sleep(2)
