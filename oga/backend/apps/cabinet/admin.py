from django.contrib import admin

from .models import (
    Acknowledgement,
    Complaint,
    Document,
    DocumentAttachment,
    Inspection,
    Opening,
    Reply,
    ReplyAttachment,
    SourceEvent,
)


class ReadOnlyAdmin(admin.ModelAdmin):
    """Данные поступают от модулей-источников и представителей; в админке — только просмотр."""

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Inspection)
class InspectionAdmin(ReadOnlyAdmin):
    list_display = ("number", "title", "source", "recipient", "status", "start")
    list_filter = ("source", "status")
    search_fields = ("number", "title", "recipient__id", "recipient__name", "source_case_id")


class DocumentAttachmentInline(admin.TabularInline):
    model = DocumentAttachment
    fields = ("filename", "size", "sha256", "source_id", "received_at")
    readonly_fields = fields
    extra = 0
    can_delete = False

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(Document)
class DocumentAdmin(ReadOnlyAdmin):
    inlines = [DocumentAttachmentInline]
    list_display = ("number", "kind", "version", "action_type", "inspection", "sent_at")
    list_filter = ("inspection__source", "kind")
    search_fields = ("number", "source_document_id", "inspection__number")


@admin.register(Acknowledgement)
class AcknowledgementAdmin(ReadOnlyAdmin):
    list_display = ("document", "actor_name", "at")


@admin.register(Opening)
class OpeningAdmin(ReadOnlyAdmin):
    list_display = ("document", "actor_name", "at")


class ReplyAttachmentInline(admin.TabularInline):
    model = ReplyAttachment
    fields = ("position", "filename", "size", "sha256")
    readonly_fields = fields
    extra = 0
    can_delete = False

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(Reply)
class ReplyAdmin(ReadOnlyAdmin):
    list_display = ("document", "type", "point_id", "decision", "status", "actor_name", "at")
    list_filter = ("type", "status", "document__inspection__source")
    inlines = [ReplyAttachmentInline]


@admin.register(SourceEvent)
class SourceEventAdmin(ReadOnlyAdmin):
    list_display = ("source", "seq", "type", "created_at")
    list_filter = ("source", "type")


@admin.register(Complaint)
class ComplaintAdmin(ReadOnlyAdmin):
    list_display = ("number", "status", "recipient", "document", "submitted_at", "registered_on", "due_on")
    list_filter = ("status",)
    search_fields = ("number", "external_id", "recipient__id", "recipient__name")
