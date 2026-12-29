import secrets
import uuid

from django.db import models

from apps.directory.models import SaqObject


class Representative(models.Model):
    """Учётка представителя объекта в SAQ ID. Объект определяется привязкой учётки, а не данными формы."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    issuer = models.CharField(max_length=255)
    subject = models.CharField(max_length=255)
    represented = models.ForeignKey(SaqObject, on_delete=models.PROTECT, related_name="representatives")
    full_name = models.CharField(max_length=255)
    is_active = models.BooleanField(default=True)
    last_login_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = "представитель"
        verbose_name_plural = "представители"
        constraints = [models.UniqueConstraint(fields=["issuer", "subject"], name="unique_federated_identity")]

    def __str__(self) -> str:
        return f"{self.full_name} · {self.represented_id}"

    # DRF: request.user — представитель
    is_authenticated = True
    is_anonymous = False


def _session_id() -> str:
    return secrets.token_urlsafe(48)


class AuthSession(models.Model):
    id = models.CharField(primary_key=True, max_length=64, default=_session_id, editable=False)
    representative = models.ForeignKey(Representative, on_delete=models.CASCADE, related_name="sessions")
    # keycloak — вход через SAQ ID
    provider = models.CharField(max_length=16)
    access_token = models.TextField(blank=True)
    refresh_token = models.TextField(blank=True)
    id_token = models.TextField(blank=True)
    access_token_expires_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_seen_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return f"{self.representative} · {self.provider}"


class OidcAuthRequest(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    state = models.CharField(max_length=64, unique=True)
    code_verifier = models.CharField(max_length=128)
    nonce = models.CharField(max_length=64)
    redirect_target = models.CharField(max_length=512, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self) -> str:
        return self.state
