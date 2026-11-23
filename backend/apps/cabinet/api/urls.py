from django.urls import path

from .views import AcknowledgeView, AttachmentView, CabinetView, CatalogView, DocumentPdfView, RepliesView

urlpatterns = [
    path("catalog", CatalogView.as_view(), name="catalog"),
    path("cabinet", CabinetView.as_view(), name="cabinet"),
    path("documents/<uuid:pk>/pdf", DocumentPdfView.as_view(), name="document-pdf"),
    path("documents/<uuid:pk>/acknowledge", AcknowledgeView.as_view(), name="document-acknowledge"),
    path("documents/<uuid:pk>/replies", RepliesView.as_view(), name="document-replies"),
    path("attachments/<uuid:pk>", AttachmentView.as_view(), name="attachment"),
]
