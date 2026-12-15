from django.contrib import admin

from .models import ClientShare


@admin.register(ClientShare)
class ClientShareAdmin(admin.ModelAdmin):  # type: ignore[type-arg]
    list_display = ("project", "label", "created_by", "expires_at", "access_count", "created_at")
    list_select_related = ("project", "created_by")
    search_fields = ("project__name", "label")
    readonly_fields = ("token_hash", "last_accessed_at", "access_count", "created_at")
