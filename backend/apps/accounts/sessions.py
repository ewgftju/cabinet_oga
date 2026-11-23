from django.conf import settings
from django.utils import timezone

from .models import AuthSession, Representative


def create_session(representative: Representative, provider: str, **tokens) -> AuthSession:
    representative.last_login_at = timezone.now()
    representative.save(update_fields=["last_login_at"])
    return AuthSession.objects.create(representative=representative, provider=provider, **tokens)


def set_session_cookie(response, session: AuthSession) -> None:
    response.set_cookie(
        settings.API_SESSION_COOKIE_NAME,
        session.pk,
        max_age=int(settings.API_SESSION_MAX_AGE.total_seconds()),
        httponly=True,
        secure=settings.API_SESSION_COOKIE_SECURE,
        samesite="Lax",
        path="/",
    )


def clear_session_cookie(response) -> None:
    response.delete_cookie(settings.API_SESSION_COOKIE_NAME, path="/")


def session_from_request(request) -> AuthSession | None:
    session_id = request.COOKIES.get(settings.API_SESSION_COOKIE_NAME)
    if not session_id:
        return None
    session = (
        AuthSession.objects.select_related("representative__represented").filter(pk=session_id).first()
    )
    if session is None:
        return None
    if timezone.now() - session.created_at > settings.API_SESSION_MAX_AGE:
        session.delete()
        return None
    return session
