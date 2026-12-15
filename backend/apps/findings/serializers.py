from typing import Any

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.accounts.models import User
from apps.organizations.models import Membership, Organization

from .cvss import (
    InvalidCVSSVectorError,
    calculate_cvss_v31_base_score,
    severity_for_cvss_score,
)
from .models import Finding, allowed_transitions_for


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
            "first_seen",
            "last_seen",
            "created_at",
            "updated_at",
        )

    def validate_title(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Finding title cannot be blank.")
        return cleaned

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
        # If creating a finding with a CVSS vector and no explicit severity, derive severity.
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
