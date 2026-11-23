from django.contrib import admin

from .models import SaqObject


@admin.register(SaqObject)
class SaqObjectAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "sector", "category", "region")
    list_filter = ("sector", "category")
    search_fields = ("id", "name")
