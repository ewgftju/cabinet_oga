from django.contrib import admin

from .models import Representative


@admin.register(Representative)
class RepresentativeAdmin(admin.ModelAdmin):
    list_display = ("full_name", "represented", "issuer", "is_active", "last_login_at")
    list_filter = ("is_active",)
    search_fields = ("full_name", "subject", "represented__id", "represented__name")
    readonly_fields = ("issuer", "subject", "last_login_at")
