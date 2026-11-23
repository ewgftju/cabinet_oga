from django.db import DatabaseError, connection
from django.http import JsonResponse
from django.views import defaults

from .i18n import language, t


def health_check(request):
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except DatabaseError:
        return JsonResponse({"status": "unavailable"}, status=503)
    return JsonResponse({"status": "ok"})


def server_error(request, *args, **kwargs):
    if request.path.startswith("/api/"):
        return JsonResponse({"error": t("server_error", language(request)), "code": "server_error"}, status=500)
    return defaults.server_error(request, *args, **kwargs)


def page_not_found(request, exception, *args, **kwargs):
    if request.path.startswith("/api/"):
        return JsonResponse({"error": t("route_not_found", language(request)), "code": "route_not_found"}, status=404)
    return defaults.page_not_found(request, exception, *args, **kwargs)
