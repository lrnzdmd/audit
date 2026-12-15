from typing import Any

from django.conf import settings
from django.core.files.uploadedfile import UploadedFile
from django.urls import reverse
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.accounts.models import User
from apps.organizations.models import Membership, Organization

from .cvss import (
    InvalidCVSSVectorError,
    calculate_cvss_v31_base_score,
    severity_for_cvss_score,
)
from .models import Comment, Evidence, Finding, allowed_transitions_for
from .upload_validation import EvidenceValidationError, inspect_evidence_upload


def _strip_nul(text: str) -> str:
    return text.replace("\x00", "")


class FindingSerializer(serializers.ModelSerializer[Finding]):
    cvss_score = serializers.DecimalField(
        max_digits=3,
        decimal_places=1,
        read_only=True,
        allow_null=True,
        coerce_to_string=False,
    )
    assignee_id = serializers.PrimaryKeyRelatedField(
        source="assignee",
        queryset=User.objects.filter(is_active=True),
        required=False,
        allow_null=True,
    )
    assignee_name = serializers.SerializerMethodField()
    assignee_email = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()
    created_by_email = serializers.SerializerMethodField()
    allowed_transitions = serializers.SerializerMethodField()
    comment_count = serializers.SerializerMethodField()
    evidence_count = serializers.SerializerMethodField()

    class Meta:
        model = Finding
        fields = (
            "id",
            "project_id",
            "title",
            "description",
            "severity",
            "cvss_vector",
            "cvss_score",
            "status",
            "allowed_transitions",
            "category",
            "affected_component",
            "recommendation",
            "fingerprint",
            "source",
            "assignee_id",
            "assignee_name",
            "assignee_email",
            "created_by_name",
            "created_by_email",
            "comment_count",
            "evidence_count",
            "first_seen",
            "last_seen",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "project_id",
            "cvss_score",
            "allowed_transitions",
            "fingerprint",
            "source",
            "assignee_name",
            "assignee_email",
            "created_by_name",
            "created_by_email",
            "comment_count",
            "evidence_count",
            "first_seen",
            "last_seen",
            "created_at",
            "updated_at",
        )

    def validate_title(self, value: str) -> str:
        cleaned = _strip_nul(value).strip()
        if not cleaned:
            raise serializers.ValidationError("Finding title cannot be blank.")
        return cleaned

    def validate_description(self, value: str) -> str:
        return _strip_nul(value)

    def validate_recommendation(self, value: str) -> str:
        return _strip_nul(value)

    def validate_cvss_vector(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            return ""
        try:
            calculate_cvss_v31_base_score(cleaned)
        except InvalidCVSSVectorError as error:
            raise serializers.ValidationError(str(error)) from error
        return cleaned

    def validate_assignee_id(self, value: User | None) -> User | None:
        if value is None:
            return None
        organization: Organization | None = self.context.get("organization")
        if (
            organization is not None
            and not Membership.objects.filter(organization=organization, user=value).exists()
        ):
            raise serializers.ValidationError("Assignee must be a member of this organization.")
        return value

    def validate_status(self, value: str) -> str:
        instance = self.instance if isinstance(self.instance, Finding) else None
        if instance is None:
            if value != Finding.Status.OPEN:
                raise serializers.ValidationError("New findings must start with status 'open'.")
            return value
        if value == instance.status:
            return value
        allowed = allowed_transitions_for(instance.status)
        if value not in allowed:
            allowed_list = ", ".join(allowed)
            raise serializers.ValidationError(
                f"Cannot transition from '{instance.status}' to '{value}'. "
                f"Allowed next statuses: {allowed_list}."
            )
        return value

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if (
            self.instance is None
            and attrs.get("cvss_vector")
            and isinstance(self.initial_data, dict)
            and "severity" not in self.initial_data
        ):
            score = calculate_cvss_v31_base_score(attrs["cvss_vector"])
            attrs["severity"] = severity_for_cvss_score(score)
        return attrs

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_assignee_name(self, obj: Finding) -> str | None:
        return obj.assignee.full_name if obj.assignee else None

    @extend_schema_field(serializers.EmailField(allow_null=True))
    def get_assignee_email(self, obj: Finding) -> str | None:
        return obj.assignee.email if obj.assignee else None

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_created_by_name(self, obj: Finding) -> str | None:
        return obj.created_by.full_name if obj.created_by else None

    @extend_schema_field(serializers.EmailField(allow_null=True))
    def get_created_by_email(self, obj: Finding) -> str | None:
        return obj.created_by.email if obj.created_by else None

    @extend_schema_field(
        serializers.ListField(child=serializers.ChoiceField(choices=Finding.Status.choices))
    )
    def get_allowed_transitions(self, obj: Finding) -> list[str]:
        return allowed_transitions_for(obj.status)

    @extend_schema_field(serializers.IntegerField())
    def get_comment_count(self, obj: Finding) -> int:
        annotated = getattr(obj, "comment_count", None)
        return annotated if isinstance(annotated, int) else obj.comments.count()

    @extend_schema_field(serializers.IntegerField())
    def get_evidence_count(self, obj: Finding) -> int:
        annotated = getattr(obj, "evidence_count", None)
        return annotated if isinstance(annotated, int) else obj.evidence_items.count()


class CommentSerializer(serializers.ModelSerializer[Comment]):
    author_id = serializers.IntegerField(source="author.id", read_only=True)
    author_name = serializers.CharField(source="author.full_name", read_only=True)
    author_email = serializers.EmailField(source="author.email", read_only=True)

    class Meta:
        model = Comment
        fields = (
            "id",
            "finding_id",
            "author_id",
            "author_name",
            "author_email",
            "body",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "finding_id",
            "author_id",
            "author_name",
            "author_email",
            "created_at",
            "updated_at",
        )

    def validate_body(self, value: str) -> str:
        cleaned = _strip_nul(value).strip()
        if not cleaned:
            raise serializers.ValidationError("Comment body cannot be blank.")
        return cleaned


class EvidenceSerializer(serializers.ModelSerializer[Evidence]):
    uploaded_by_id = serializers.SerializerMethodField()
    uploaded_by_name = serializers.SerializerMethodField()
    uploaded_by_email = serializers.SerializerMethodField()
    download_url = serializers.SerializerMethodField()

    class Meta:
        model = Evidence
        fields = (
            "id",
            "finding_id",
            "kind",
            "title",
            "original_filename",
            "content_type",
            "file_size",
            "snippet",
            "download_url",
            "uploaded_by_id",
            "uploaded_by_name",
            "uploaded_by_email",
            "created_at",
        )
        read_only_fields = fields

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_uploaded_by_id(self, obj: Evidence) -> int | None:
        return obj.uploaded_by_id

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_uploaded_by_name(self, obj: Evidence) -> str | None:
        return obj.uploaded_by.full_name if obj.uploaded_by else None

    @extend_schema_field(serializers.EmailField(allow_null=True))
    def get_uploaded_by_email(self, obj: Evidence) -> str | None:
        return obj.uploaded_by.email if obj.uploaded_by else None

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_download_url(self, obj: Evidence) -> str | None:
        if obj.kind != Evidence.Kind.FILE:
            return None
        finding = obj.finding
        return reverse(
            "finding-evidence-download",
            kwargs={
                "org_id": finding.project.organization_id,
                "project_id": finding.project_id,
                "finding_id": obj.finding_id,
                "pk": obj.pk,
            },
        )


class CreateEvidenceSerializer(serializers.Serializer[Evidence]):
    title = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    file = serializers.FileField(required=False, allow_null=True, write_only=True)
    snippet = serializers.CharField(
        max_length=50000,
        required=False,
        allow_blank=True,
        default="",
        trim_whitespace=False,
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        uploaded: UploadedFile[bytes] | None = attrs.get("file")
        raw_snippet: str = _strip_nul(attrs.get("snippet", ""))
        has_file = uploaded is not None
        has_snippet = bool(raw_snippet.strip())

        if has_file and has_snippet:
            raise serializers.ValidationError("Provide either a file or a snippet, not both.")
        if not has_file and not has_snippet:
            raise serializers.ValidationError(
                "Provide either an uploaded file or a non-empty text snippet."
            )

        title = _strip_nul(attrs.get("title", "")).strip()

        if uploaded is not None:
            try:
                if uploaded.file is None:
                    raise EvidenceValidationError("Uploaded file is empty.")
                verified = inspect_evidence_upload(
                    uploaded.file,
                    original_name=uploaded.name,
                    declared_size=uploaded.size,
                    max_bytes=settings.EVIDENCE_MAX_UPLOAD_BYTES,
                )
            except EvidenceValidationError as error:
                raise serializers.ValidationError({"file": [str(error)]}) from error

            # Force a safe server-verified extension on storage; never keep user path/ext.
            uploaded.name = f"upload{verified.extension}"
            attrs["verified"] = verified
            attrs["title"] = title or verified.safe_original_filename[:150]
            attrs["snippet"] = ""
        else:
            if not title:
                raise serializers.ValidationError(
                    {"title": ["Title is required for snippet evidence."]}
                )
            attrs["title"] = title
            attrs["snippet"] = raw_snippet

        return attrs

    def create(self, validated_data: dict[str, Any]) -> Evidence:
        finding: Finding = self.context["finding"]
        uploaded_by: User = self.context["user"]
        uploaded: UploadedFile[bytes] | None = validated_data.get("file")

        if uploaded is not None:
            verified = validated_data["verified"]
            return Evidence.objects.create(
                finding=finding,
                uploaded_by=uploaded_by,
                kind=Evidence.Kind.FILE,
                title=validated_data["title"],
                file=uploaded,
                original_filename=verified.safe_original_filename,
                content_type=verified.content_type,
                file_size=verified.size_bytes,
            )

        return Evidence.objects.create(
            finding=finding,
            uploaded_by=uploaded_by,
            kind=Evidence.Kind.SNIPPET,
            title=validated_data["title"],
            snippet=validated_data["snippet"],
        )
