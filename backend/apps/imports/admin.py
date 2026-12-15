from django.contrib import admin

from .models import ScanImport


@admin.register(ScanImport)
class ScanImportAdmin(admin.ModelAdmin):  # type: ignore[type-arg]
    list_display = (
        "id",
        "project",
        "tool",
        "status",
        "progress",
        "created_count",
        "updated_count",
        "unchanged_count",
        "missing_count",
        "created_at",
    )
    list_filter = ("tool", "status")
    search_fields = ("original_filename", "project__name")
    autocomplete_fields = ("project", "uploaded_by")
