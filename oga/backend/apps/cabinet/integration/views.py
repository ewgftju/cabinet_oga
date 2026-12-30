"""API для модулей ВГА, СВА и профконтроля. Вызов — служебным токеном SAQ ID (saq_platform.s2s):
направление определяется по azp служебного клиента (SERVICE_CLIENTS), а не по данным запроса."""
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiExample, OpenApiParameter, OpenApiResponse, extend_schema
from rest_framework import status
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from saq_platform.s2s import ServicePrincipal, ServiceTokenAuthentication

from apps.cabinet import catalog, complaints, services
from apps.cabinet.files import file_response
from apps.core.exceptions import Problem
from apps.directory.models import SaqObject

TAG = ["Интеграция с модулями-источниками"]

DELIVERY_EXAMPLE = {
    "recipient": "000000000101",
    "audience": "subject",
    "status": "sent",
    "case": {
        "id": "unique-case-2026",
        "revision": 1,
        "number": "ВГА-2026-042",
        "title": "Аудит использования бюджетных средств",
        "issuer": "Департамент внутреннего государственного аудита",
        "start": "2026-10-26",
        "end": "2026-11-20",
        "status": "active",
    },
    "document": {
        "id": "outgoing-order-17",
        "kind": "instruction",
        "version": 1,
        "number": "42/01",
        "sentAt": "2026-10-26T05:30:00Z",
        "pdfBase64": "<PDF в base64>",
    },
}
RESULT = {"type": "object", "properties": {
    "caseId": {"type": "string", "format": "uuid"},
    "documentId": {"type": "string", "format": "uuid"},
    "created": {"type": "boolean"},
}}
ERROR = {"type": "object", "properties": {"error": {"type": "string"}}}


class IsSourceModule(BasePermission):
    def has_permission(self, request, view):
        return isinstance(request.user, ServicePrincipal) and request.user.source in catalog.DIRECTIONS


class SourceView(APIView):
    authentication_classes = [ServiceTokenAuthentication]
    permission_classes = [IsSourceModule]
    throttle_scope = "integration"
    # Лимит модулей — по scope; общий пользовательский лимит к ним не применяется
    throttle_classes = [ScopedRateThrottle]

    @property
    def source(self) -> str:
        return self.request.user.source


class DeliveriesView(SourceView):
    @extend_schema(
        tags=TAG,
        summary="Направить документ объекту",
        description=(
            "Регистрирует отправленную версию печатной формы. Дело определяется модулем (по токену), `case.id` "
            "и получателем. Точный повтор возвращает прежний результат (200), изменённая форма под прежней "
            "версией — 409. Виды документов — `kinds` модуля в `/api/catalog`; вид `other` требует `title` "
            "(и необязательный `titleKk`). `document.action` — что ожидается от объекта: `points` (с "
            "`document.points` `[{id, text, deadline}]`), `reply` (`allowRefusal`), `decision` (`options` из "
            "`sign`, `sign-with-objections`, `refuse`); `deadline` — срок ответа, `rework` — письмо о возврате "
            "исполнения рекомендации. Без `action` — только "
            "ознакомление. PDF до 20 МБ. `recipientCard` — карточка получателя `{idType, sector, category, "
            "name, region}`: кабинет создаёт или обновляет её."
        ),
        request=OpenApiTypes.OBJECT,
        examples=[OpenApiExample("Поручение ВГА", value=DELIVERY_EXAMPLE, request_only=True)],
        responses={
            201: OpenApiResponse(RESULT, description="Версия зарегистрирована"),
            200: OpenApiResponse(RESULT, description="Повтор ранее зарегистрированной версии"),
            400: OpenApiResponse(ERROR, description="Некорректные реквизиты, вид или PDF"),
            409: OpenApiResponse(ERROR, description="Изменённая форма под прежней версией"),
            422: OpenApiResponse(ERROR, description="Получатель неизвестен или направление не соответствует карточке"),
        },
    )
    def post(self, request):
        result = services.deliver(self.source, request.data)
        return Response(result, status=status.HTTP_201_CREATED if result["created"] else status.HTTP_200_OK)


class ObjectView(SourceView):
    @extend_schema(
        tags=TAG,
        summary="Карточка объекта по БИН/ИИН",
        description="Есть ли у объекта карточка справочника — то есть дойдёт ли до него документ модуля.",
        responses={
            200: OpenApiResponse({"type": "object", "properties": {
                "id": {"type": "string"}, "name": {"type": "string"}, "region": {"type": "string"},
            }}),
            404: OpenApiResponse(ERROR, description="Карточки нет"),
        },
    )
    def get(self, request, bin):
        card = SaqObject.objects.filter(pk=bin).first()
        if card is None:
            raise Problem(status.HTTP_404_NOT_FOUND, "unknown_recipient")
        return Response({"id": card.id, "name": card.name, "region": card.region})


class CasesView(SourceView):
    @extend_schema(
        tags=TAG,
        summary="Обновить реквизиты и статус дела",
        description="Тело: `{recipient, case}`. Нужна увеличенная `case.revision`; повтор старой редакции не "
        "откатывает статус. Статусы: `active`, `execution`, `closed`.",
        request=OpenApiTypes.OBJECT,
        responses={200: OpenApiResponse(RESULT), 404: OpenApiResponse(ERROR), 409: OpenApiResponse(ERROR)},
    )
    def patch(self, request):
        return Response(services.update_case(self.source, request.data))


class EventsView(SourceView):
    @extend_schema(
        tags=TAG,
        summary="События для источника",
        description=(
            "До 100 событий направления по возрастанию `seq`. Сохраните последний обработанный `seq` и передайте "
            "его в `after`. `opened` — открытие печатной формы, каждое отдельно (openingId, actor, actorId, at); "
            "`acknowledged` — отметка (actor, actorId, at); `reply` — ответ объекта (replyId, "
            "replyType points|reply|decision, pointId, decision, text, completed, attachments [{id, filename, "
            "size}], actor, actorId, at). В каждом событии — recipient, caseId, documentId и version в "
            "идентификаторах источника."
        ),
        parameters=[OpenApiParameter("after", int, description="Последний обработанный seq, по умолчанию 0")],
        responses={200: OpenApiResponse({"type": "array", "items": {"type": "object"}})},
    )
    def get(self, request):
        return Response(services.events(self.source, request.query_params.get("after", "0")))


class ReviewView(SourceView):
    @extend_schema(
        tags=TAG,
        summary="Принять ответ объекта или вернуть на доработку",
        description="Тело: `{status: accepted|returned, reason}`; для возврата причина обязательна. Объект получает "
        "уведомление и может ответить повторно. Повтор того же решения возвращает текущее состояние.",
        request=OpenApiTypes.OBJECT,
        responses={200: OpenApiResponse({"type": "object"}), 404: OpenApiResponse(ERROR),
                   409: OpenApiResponse(ERROR)},
    )
    def post(self, request, pk):
        return Response(services.review_reply(self.source, pk, request.data))


class ReceiptsView(SourceView):
    @extend_schema(
        tags=TAG,
        summary="Отметить ознакомление, зафиксированное в модуле",
        description=(
            "Тело: `{recipient, caseId, documentId, version, actor, at}` в идентификаторах источника. Объект "
            "ознакомлен вне кабинета (нарочно, на бумаге) или с прежней версией документа: версия больше не "
            "ждёт отметки. `actor` — как показать отметку объекту. Отметку объекта не заменяет; события "
            "источнику не создаёт. 201 — отметка поставлена, 200 — версия уже отмечена."
        ),
        request=OpenApiTypes.OBJECT,
        responses={
            201: OpenApiResponse({"type": "object"}, description="Отметка поставлена"),
            200: OpenApiResponse({"type": "object"}, description="Версия уже отмечена"),
            400: OpenApiResponse(ERROR),
            404: OpenApiResponse(ERROR, description="Версия документа не направлялась"),
        },
    )
    def post(self, request):
        receipt, created = services.record_source_receipt(self.source, request.data)
        return Response(receipt, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class RecommendationExecutedView(SourceView):
    @extend_schema(
        tags=TAG,
        summary="Исполнение рекомендации принято",
        description="Тело: `{recipient, caseId, documentId, version, executedOn}` в идентификаторах источника. "
        "Рекомендация получает статус «Исполнена», объект — уведомление. Повтор ничего не меняет.",
        request=OpenApiTypes.OBJECT,
        responses={200: OpenApiResponse({"type": "object"}), 400: OpenApiResponse(ERROR),
                   404: OpenApiResponse(ERROR, description="Версия документа не направлялась")},
    )
    def post(self, request):
        return Response(services.record_executed(self.source, request.data))


class DocumentAppealView(SourceView):
    @extend_schema(
        tags=TAG,
        summary="Сведения для подачи жалобы по направленной версии документа",
        description=(
            "Профконтроль дополняет акт о результатах или предписание: `{recipient, caseId, documentId, version, "
            "issuedOn, appeal: {knownOn, signedOn, subject {id, name, location}, relatedAct {number, issuedOn, "
            "signedOn}, violations [{id, number, title, detail, code}], points [{id, number, title, detail}]}}`. "
            "В реквизиты версии сведения не входят; повтор заменяет их целиком."
        ),
        request=OpenApiTypes.OBJECT,
        responses={200: OpenApiResponse({"type": "object"}), 400: OpenApiResponse(ERROR),
                   404: OpenApiResponse(ERROR, description="Версия документа не направлялась")},
    )
    def post(self, request):
        return Response(complaints.store_appeal(self.source, request.data))


class DocumentAttachmentsView(SourceView):
    @extend_schema(
        tags=TAG,
        summary="Приложение к направленной версии документа",
        description=(
            "Тело: `{recipient, caseId, documentId, version, id, filename, contentBase64}` в идентификаторах "
            "источника; `id` — идентификатор файла у источника. Файл до 8 МБ, до 10 приложений на версию. Объект "
            "видит приложения рядом с документом. 201 — приложение принято, 200 — повтор того же файла, 409 "
            "`attachment_conflict` — под этим id уже принят другой файл."
        ),
        request=OpenApiTypes.OBJECT,
        responses={
            201: OpenApiResponse({"type": "object"}, description="Приложение принято"),
            200: OpenApiResponse({"type": "object"}, description="Приложение уже принято"),
            400: OpenApiResponse(ERROR),
            404: OpenApiResponse(ERROR, description="Версия документа не направлялась"),
            409: OpenApiResponse(ERROR),
        },
    )
    def post(self, request):
        result, created = services.attach_to_document(self.source, request.data)
        return Response(result, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class AttachmentView(SourceView):
    @extend_schema(
        tags=TAG,
        summary="Вложение ответа объекта",
        description="Файл, приложенный представителем; `id` — из `attachments` события `reply`.",
        responses={(200, "application/octet-stream"): OpenApiTypes.BINARY, 404: OpenApiResponse(ERROR)},
    )
    def get(self, request, pk):
        attachment = services.attachment_for_source(self.source, pk)
        return file_response(attachment.file, attachment.filename, "application/octet-stream", download=True)
