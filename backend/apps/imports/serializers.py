from typing import Any

from django.conf import settings
from django.core.files.uploadedfile import UploadedFile
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.accounts.models import User
from apps.findings.upload_validation import sanitize_original_filename
from apps.projects.models import Project

from .models import ScanImport


class ScanImportSerializer(serializers.ModelSerializer[ScanImport]):
    uploaded_by_name = serializers.SerializerMethodField()
    uploaded_by_email = serializers.SerializerMethodField()
    missing_finding_ids = serializers.ListField(
        child=serializers.IntegerField(),
        read_only=True,
    )

    class Meta:
        model = ScanImport
        fields = (
            "id",
            "project_id",
            "tool",
            "original_filename",
            "file_size",
            "status",
            "progress",
            "created_count",
            "updated_count",
            "unchanged_count",
            "missing_count",
            "missing_finding_ids",
            "error_message",
            "uploaded_by_name",
            "uploaded_by_email",
            "created_at",
            "started_at",
            "finished_at",
        )
        read_only_fields = fields

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_uploaded_by_name(self, obj: ScanImport) -> str | None:
        return obj.uploaded_by.full_name if obj.uploaded_by else None

    @extend_schema_field(serializers.EmailField(allow_null=True))
    def get_uploaded_by_email(self, obj: ScanImport) -> str | None:
        return obj.uploaded_by.email if obj.uploaded_by else None


class CreateScanImportSerializer(serializers.Serializer[ScanImport]):
    tool = serializers.ChoiceField(choices=ScanImport.Tool.choices)
    file = serializers.FileField(write_only=True)

    def validate_file(self, uploaded: UploadedFile[bytes]) -> UploadedFile[bytes]:
        max_bytes = settings.SCAN_IMPORT_MAX_BYTES
        size = uploaded.size or 0
        if size <= 0:
            raise serializers.ValidationError("Uploaded scan file is empty.")
        if size > max_bytes:
            limit_mb = max(1, max_bytes // (1024 * 1024))
            raise serializers.ValidationError(
                f"Scan file exceeds the maximum allowed size ({limit_mb} MB)."
            )
        return uploaded

    def create(self, validated_data: dict[str, Any]) -> ScanImport:
        project: Project = self.context["project"]
        user: User = self.context["user"]
        uploaded: UploadedFile[bytes] = validated_data["file"]
        safe_name = sanitize_original_filename(uploaded.name, ".json")
        file_size = int(uploaded.size or 0)
        uploaded.name = "scan.json"

        return ScanImport.objects.create(
            project=project,
            uploaded_by=user,
            tool=validated_data["tool"],
            file=uploaded,
            original_filename=safe_name,
            file_size=file_size,
            status=ScanImport.Status.PENDING,
            progress=0,
        )
