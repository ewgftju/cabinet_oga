"""Лента уведомлений SAQ объекта (все системы, общий БИН): прокси к saq-notifications."""
import httpx
import requests
from django.core.exceptions import ImproperlyConfigured
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.exceptions import Problem
from apps.core.i18n import language

from . import client

PARAMS = ("tab", "source", "category", "search", "page", "page_size", "bell")


def unavailable() -> Problem:
    return Problem(503, "notifications_unavailable")


def _doc(summary: str, operation_id: str):
    return extend_schema(tags=["Уведомления"], summary=summary, operation_id=operation_id,
                         request=OpenApiTypes.OBJECT, responses={200: OpenApiTypes.OBJECT})


@extend_schema_view(get=_doc("Лента уведомлений объекта (все системы SAQ)", "notifications_list"))
class FeedView(APIView):
    throttle_scope = "notifications"

    def forward(self, request, path="", method="GET", body=None):
        if not client.enabled():
            raise unavailable()
        params = {key: request.query_params[key] for key in PARAMS if key in request.query_params}
        params["lang"] = language(request)
        try:
            response = client.feed_request(method, path, recipient_bin=request.user.represented_id, params=params,
                                           body=body)
            if response.status_code not in {200, 400, 404, 409}:
                raise unavailable()
            data = response.json()
        except (httpx.RequestError, requests.RequestException, ValueError, ImproperlyConfigured):
            raise unavailable() from None
        return Response(data, status=response.status_code)

    def get(self, request):
        return self.forward(request)


@extend_schema_view(get=_doc("Число непрочитанных", "notifications_count"))
class CountView(FeedView):
    def get(self, request):
        return self.forward(request, "count/")


@extend_schema_view(get=_doc("Уведомление", "notifications_detail"),
                    patch=_doc("Отметить прочитанным", "notifications_mark"))
class DetailView(FeedView):
    def get(self, request, pk):
        return self.forward(request, f"{pk}/")

    def patch(self, request, pk):
        return self.forward(request, f"{pk}/", "PATCH", {"is_read": bool(request.data.get("is_read"))})


@extend_schema_view(post=_doc("Отметить все прочитанными", "notifications_read_all"))
class ReadAllView(FeedView):
    http_method_names = ["post", "options"]

    def post(self, request):
        return self.forward(request, "read-all/", "POST")
