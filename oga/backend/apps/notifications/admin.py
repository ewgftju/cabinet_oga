from django.contrib import admin

from .models import OutgoingNotification


@admin.register(OutgoingNotification)
class OutgoingNotificationAdmin(admin.ModelAdmin):
    list_display = ("created_at", "__str__", "sent_at", "attempts", "failed", "last_error")
    list_filter = ("failed",)
    readonly_fields = ("payload", "created_at", "sent_at", "attempts", "last_error")
    fields = ("payload", "created_at", "sent_at", "attempts", "next_attempt_at", "failed", "last_error")
    actions = ["retry"]

    def has_add_permission(self, request):
        return False

    @admin.action(description="Повторить доставку")
    def retry(self, request, queryset):
        from django.utils import timezone

        queryset.filter(sent_at__isnull=True).update(failed=False, attempts=0, next_attempt_at=timezone.now())
