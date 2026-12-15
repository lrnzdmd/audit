from django.contrib import admin

from .models import Finding


@admin.register(Finding)
class FindingAdmin(admin.ModelAdmin):  # type: ignore[type-arg]
    list_display = (
        "title",
        "project",
        "severity",
        "cvss_score",
        "status",
        "category",
        "source",
        "assignee",
    )
    list_filter = ("severity", "status", "category", "source")
    search_fields = ("title", "affected_component", "project__name")
    autocomplete_fields = ("project", "assignee", "created_by")
    readonly_fields = ("cvss_score", "created_at", "updated_at")
