import time

from django.conf import settings
from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.accounts.models import AuthSession, OidcAuthRequest


def cleanup() -> tuple[int, int]:
    now = timezone.now()
    sessions, _ = AuthSession.objects.filter(created_at__lt=now - settings.API_SESSION_MAX_AGE).delete()
    requests, _ = OidcAuthRequest.objects.filter(created_at__lt=now - settings.OIDC_AUTH_REQUEST_TTL).delete()
    return sessions, requests


class Command(BaseCommand):
    help = "Удаляет истёкшие сессии представителей и незавершённые запросы входа"

    def add_arguments(self, parser):
        parser.add_argument("--interval", type=int, default=0, help="Повторять каждые N секунд (0 — один раз)")

    def handle(self, *args, interval: int = 0, **options):
        while True:
            sessions, requests = cleanup()
            self.stdout.write(f"housekeeping: sessions={sessions} oidc_requests={requests}")
            if interval <= 0:
                return
            time.sleep(interval)
