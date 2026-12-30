from django.urls import path

from .views import (
    AcknowledgeView,
    AttachmentView,
    CabinetView,
    CatalogView,
    ComplaintFileView,
    ComplaintOriginalView,
    ComplaintsView,
    DocumentAttachmentView,
    DocumentComplaintView,
    DocumentPdfView,
    ExecutionWordView,
    RepliesView,
)

urlpatterns = [
    path("catalog", CatalogView.as_view(), name="catalog"),
    path("cabinet", CabinetView.as_view(), name="cabinet"),
    path("documents/<uuid:pk>/pdf", DocumentPdfView.as_view(), name="document-pdf"),
    path("documents/<uuid:pk>/acknowledge", AcknowledgeView.as_view(), name="document-acknowledge"),
    path("documents/<uuid:pk>/replies", RepliesView.as_view(), name="document-replies"),
    path("documents/<uuid:pk>/execution-word", ExecutionWordView.as_view(), name="document-execution-word"),
    path("documents/<uuid:pk>/complaint", DocumentComplaintView.as_view(), name="document-complaint"),
    path("complaints", ComplaintsView.as_view(), name="complaints"),
    path("complaints/files/<uuid:pk>", ComplaintFileView.as_view(), name="complaint-file"),
    path("complaints/<uuid:pk>/original", ComplaintOriginalView.as_view(), name="complaint-original"),
    path("documents/attachments/<uuid:pk>", DocumentAttachmentView.as_view(), name="document-attachment"),
    path("attachments/<uuid:pk>", AttachmentView.as_view(), name="attachment"),
]
