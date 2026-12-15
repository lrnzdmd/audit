from django.contrib import admin

from .models import Project


@admin.register(Project)
class ProjectAdmin(admin.ModelAdmin):  # type: ignore[type-arg]
    list_display = ("name", "client_name", "organization", "status", "start_date", "end_date")
    list_filter = ("status", "organization")
    search_fields = ("name", "client_name", "organization__name")
    autocomplete_fields = ("organization", "created_by")
