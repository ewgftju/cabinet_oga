from django.urls import path

from .views import (
    AttachmentView,
    CasesView,
    DeliveriesView,
    DocumentAppealView,
    EventsView,
    ReceiptsView,
    ReviewView,
)

urlpatterns = [
    path("deliveries", DeliveriesView.as_view(), name="integration-deliveries"),
    path("receipts", ReceiptsView.as_view(), name="integration-receipts"),
    path("documents/appeal", DocumentAppealView.as_view(), name="integration-document-appeal"),
    path("cases", CasesView.as_view(), name="integration-cases"),
    path("events", EventsView.as_view(), name="integration-events"),
    path("replies/<uuid:pk>/review", ReviewView.as_view(), name="integration-review"),
    path("attachments/<uuid:pk>", AttachmentView.as_view(), name="integration-attachment"),
]
