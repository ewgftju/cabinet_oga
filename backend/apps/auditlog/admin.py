from django.contrib import admin

from .models import AuditEvent


@admin.register(AuditEvent)
class AuditEventAdmin(admin.ModelAdmin):
    list_display = ("occurred_at", "kind", "action", "outcome", "actor_id", "status_code", "path")
    list_filter = ("kind", "outcome", "action")
    search_fields = ("actor_id", "object_id", "request_id", "path")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
