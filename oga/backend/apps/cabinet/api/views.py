import re

from django.http import HttpResponse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.views import actor_of
from apps.cabinet import catalog, complaints, services, word
from apps.cabinet.files import file_response
from apps.core.i18n import language

TAG = ["Кабинет представителя"]


def doc(summary: str, response=OpenApiTypes.OBJECT, request=None):
    return extend_schema(tags=TAG, summary=summary, request=request, responses={200: response})


def _safe(value: str) -> str:
    return re.sub(r"[^\w.-]+", "-", value).strip("-") or "document"


class CatalogView(APIView):
    @doc("Справочники: модули, секторы, категории, виды документов, действия и статусы")
    def get(self, request):
        return Response(catalog.as_json(language(request)))


class CabinetView(APIView):
    """Реестр дел объекта, к которому привязана учётка. Параметры запроса не меняют получателя."""

    @doc("Карточка объекта и реестр дел с документами, отметками и ответами")
    def get(self, request):
        data = services.cabinet_json(request.user.represented, actor_of(request), language(request))
        response = Response(data)
        response["Cache-Control"] = "no-store"
        return response


class DocumentPdfView(APIView):
    @extend_schema(tags=TAG, summary="Печатная форма PDF (?download — скачать). Отметку не создаёт, открытие "
                   "пишет в журнал (событие opened)", responses={(200, "application/pdf"): OpenApiTypes.BINARY})
    def get(self, request, pk):
        document = services.owned_document(request.user.represented_id, pk)
        name = f"{_safe(document.inspection.number)}_{_safe(document.number)}_v{document.version}.pdf"
        response = file_response(document.pdf, name, "application/pdf", download="download" in request.query_params)
        # Открытием считается выдача файла: окно документа запрашивает его один раз, и это доказывает, что текст дошёл
        services.record_opening(document, actor_of(request))
        return response


class AcknowledgeView(APIView):
    @doc("Подтвердить ознакомление с версией (одна отметка на объект)")
    def post(self, request, pk):
        return Response(services.acknowledge(request.user.represented_id, pk, actor_of(request)))


class RepliesView(APIView):
    throttle_scope = "responses"

    @doc(
        "Ответ объекта (multipart): requestId; по пунктам — pointId, text, completed, files; на запрос — "
        "decision answer|refusal, text, files (исполнение рекомендации — ещё executionResult, leader, "
        "leaderPosition, keepFiles); решение — decision из action.options, text, files",
        request={"multipart/form-data": OpenApiTypes.OBJECT},
    )
    def post(self, request, pk):
        result = services.respond(
            request.user.represented_id, pk, actor_of(request), request.data, request.FILES.getlist("files")
        )
        return Response(result)


class ExecutionWordView(APIView):
    @extend_schema(tags=TAG, summary="Печатная форма исполнения рекомендации в Word по значениям формы, без записи "
                   "({text, leader, leaderPosition})", request=OpenApiTypes.OBJECT,
                   responses={(200, word.MIME): OpenApiTypes.BINARY})
    def post(self, request, pk):
        services.owned_document(request.user.represented_id, pk)
        text, leader, position = (str(request.data.get(key) or "") for key in ("text", "leader", "leaderPosition"))
        content = word.execution(body=text, position=position, leader=leader,
                                 organization=request.user.represented.name, executor=request.user.full_name)
        return HttpResponse(content, content_type=word.MIME, headers={"Cache-Control": "no-store"})


class ComplaintsView(APIView):
    @doc("Жалобы объекта в Апелляционную комиссию: черновики и поданные")
    def get(self, request):
        response = Response(complaints.registry_json(request.user.represented_id, language(request)))
        response["Cache-Control"] = "no-store"
        return response


class DocumentComplaintView(APIView):
    throttle_scope = "responses"

    @doc(
        "Жалоба на акт о результатах или предписание профконтроля (multipart): action draft|submit, payload — "
        "JSON {id, revision, lang, postalAddress, leader, leaderPosition, other, grounds [{id, pointId, "
        "circumstances, keep}]}, новые файлы пункта — части files:<id пункта>",
        request={"multipart/form-data": OpenApiTypes.OBJECT},
    )
    def post(self, request, pk):
        result = complaints.save(
            request.user.represented, pk, actor_of(request), request.data.get("payload"), request.FILES,
            submit=request.data.get("action") == "submit", lang=language(request),
        )
        return Response(result)


class ComplaintFileView(APIView):
    @extend_schema(tags=TAG, summary="Приложение к пункту жалобы",
                   responses={(200, "application/octet-stream"): OpenApiTypes.BINARY})
    def get(self, request, pk):
        item = complaints.owned_file(request.user.represented_id, pk)
        return file_response(item.file, item.filename, "application/octet-stream", download=True)


class ComplaintOriginalView(APIView):
    @extend_schema(tags=TAG, summary="Подписанная жалоба PDF (?download — скачать)",
                   responses={(200, "application/pdf"): OpenApiTypes.BINARY})
    def get(self, request, pk):
        complaint = complaints.owned_submitted(request.user.represented_id, pk)
        name = f"Жалоба_{_safe(complaint.number)}.pdf"
        return file_response(complaint.original, name, "application/pdf",
                             download="download" in request.query_params)


class DocumentAttachmentView(APIView):
    @extend_schema(tags=TAG, summary="Приложение к полученному документу",
                   responses={(200, "application/octet-stream"): OpenApiTypes.BINARY})
    def get(self, request, pk):
        attachment = services.document_attachment_for_recipient(request.user.represented_id, pk)
        return file_response(attachment.file, attachment.filename, "application/octet-stream", download=True)


class AttachmentView(APIView):
    @extend_schema(tags=TAG, summary="Вложение своего ответа",
                   responses={(200, "application/octet-stream"): OpenApiTypes.BINARY})
    def get(self, request, pk):
        attachment = services.attachment_for_recipient(request.user.represented_id, pk)
        return file_response(attachment.file, attachment.filename, "application/octet-stream", download=True)
