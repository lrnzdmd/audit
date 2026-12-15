from django.contrib import admin

from .models import Comment, Evidence, Finding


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


@admin.register(Comment)
class CommentAdmin(admin.ModelAdmin):  # type: ignore[type-arg]
    list_display = ("id", "finding", "author", "created_at")
    search_fields = ("finding__title", "author__email", "body")
    autocomplete_fields = ("finding", "author")


@admin.register(Evidence)
class EvidenceAdmin(admin.ModelAdmin):  # type: ignore[type-arg]
    list_display = (
        "title",
        "finding",
        "kind",
        "content_type",
        "file_size",
        "uploaded_by",
        "created_at",
    )
    list_filter = ("kind", "content_type")
    search_fields = ("title", "original_filename", "finding__title")
    autocomplete_fields = ("finding", "uploaded_by")
