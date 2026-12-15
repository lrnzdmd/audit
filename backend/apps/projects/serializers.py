from typing import Any

from django.core.validators import URLValidator
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from .models import Project


class ProjectSerializer(serializers.ModelSerializer[Project]):
    target_urls = serializers.ListField(
        child=serializers.URLField(
            max_length=2048,
            validators=[URLValidator(schemes=["http", "https"])],
        ),
        max_length=20,
        required=False,
        default=list,
    )
    created_by_name = serializers.SerializerMethodField()
    created_by_email = serializers.SerializerMethodField()

    class Meta:
        model = Project
        fields = (
            "id",
            "organization_id",
            "name",
            "client_name",
            "description",
            "target_urls",
            "start_date",
            "end_date",
            "status",
            "created_by_name",
            "created_by_email",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "organization_id",
            "created_by_name",
            "created_by_email",
            "created_at",
            "updated_at",
        )

    def validate_name(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Project name cannot be blank.")
        return cleaned

    def validate_client_name(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Client name cannot be blank.")
        return cleaned

    def validate_target_urls(self, value: list[str]) -> list[str]:
        seen: set[str] = set()
        unique: list[str] = []
        for raw_url in value:
            url = raw_url.strip()
            if url and url not in seen:
                seen.add(url)
                unique.append(url)
        return unique

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        instance = self.instance if isinstance(self.instance, Project) else None
        start_date = attrs.get("start_date", instance.start_date if instance else None)
        end_date = attrs.get("end_date", instance.end_date if instance else None)
        if start_date and end_date and end_date < start_date:
            raise serializers.ValidationError(
                {"end_date": ["End date must be on or after the start date."]}
            )
        return attrs

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_created_by_name(self, obj: Project) -> str | None:
        return obj.created_by.full_name if obj.created_by else None

    @extend_schema_field(serializers.EmailField(allow_null=True))
    def get_created_by_email(self, obj: Project) -> str | None:
        return obj.created_by.email if obj.created_by else None
