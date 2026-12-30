from django.urls import path

from .views import (
    AttachmentView,
    CasesView,
    DeliveriesView,
    DocumentAppealView,
    DocumentAttachmentsView,
    EventsView,
    ObjectView,
    ReceiptsView,
    RecommendationExecutedView,
    ReviewView,
)

urlpatterns = [
    path("deliveries", DeliveriesView.as_view(), name="integration-deliveries"),
    path("receipts", ReceiptsView.as_view(), name="integration-receipts"),
    path("documents/appeal", DocumentAppealView.as_view(), name="integration-document-appeal"),
    path("documents/attachments", DocumentAttachmentsView.as_view(), name="integration-document-attachments"),
    path("documents/executed", RecommendationExecutedView.as_view(), name="integration-document-executed"),
    path("objects/<str:bin>", ObjectView.as_view(), name="integration-object"),
    path("cases", CasesView.as_view(), name="integration-cases"),
    path("events", EventsView.as_view(), name="integration-events"),
    path("replies/<uuid:pk>/review", ReviewView.as_view(), name="integration-review"),
    path("attachments/<uuid:pk>", AttachmentView.as_view(), name="integration-attachment"),
]
