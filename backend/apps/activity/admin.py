from django.contrib import admin

from .models import ActivityLog


@admin.register(ActivityLog)
class ActivityLogAdmin(admin.ModelAdmin):  # type: ignore[type-arg]
    list_display = (
        "created_at",
        "organization",
        "project",
        "actor",
        "verb",
        "target_type",
        "target_label",
    )
    list_filter = ("verb", "target_type", "organization")
    search_fields = ("target_label", "actor__email", "verb")
    readonly_fields = ("created_at",)
