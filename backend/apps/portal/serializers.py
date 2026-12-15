from typing import Any

from rest_framework import serializers

from apps.findings.models import Finding

from .models import ClientShare


def _clean_label(value: str) -> str:
    return value.replace("\x00", "").strip()


class ClientShareSerializer(serializers.ModelSerializer[ClientShare]):
    class Meta:
        model = ClientShare
        fields = (
            "id",
            "label",
            "expires_at",
            "last_accessed_at",
            "access_count",
            "created_at",
        )
        read_only_fields = fields


class CreateClientShareSerializer(serializers.Serializer[dict[str, Any]]):
    # `label` shadows DRF's own Field.label attribute in the stubs.
    label = serializers.CharField(  # type: ignore[assignment]
        max_length=120,
        required=False,
        allow_blank=True,
        default="",
    )
    expires_in_days = serializers.IntegerField(
        min_value=1,
        max_value=365,
        required=False,
        allow_null=True,
        default=None,
    )

    def validate_label(self, value: str) -> str:
        return _clean_label(value)


class ClientShareCreatedSerializer(serializers.Serializer[dict[str, Any]]):
    id = serializers.IntegerField()
    label = serializers.CharField()  # type: ignore[assignment]
    token = serializers.CharField()
    expires_at = serializers.DateTimeField(allow_null=True)
    created_at = serializers.DateTimeField()


class PortalFindingSerializer(serializers.ModelSerializer[Finding]):
    """Client-facing finding fields.

    Internal artifacts (assignees, comments, evidence, scanner fingerprints)
    are deliberately omitted.
    """

    cvss_score = serializers.DecimalField(
        max_digits=3,
        decimal_places=1,
        read_only=True,
        allow_null=True,
        coerce_to_string=False,
    )

    class Meta:
        model = Finding
        fields = (
            "id",
            "title",
            "description",
            "severity",
            "cvss_score",
            "status",
            "category",
            "affected_component",
            "recommendation",
            "first_seen",
            "last_seen",
        )
        read_only_fields = fields


class PortalProjectSerializer(serializers.Serializer[dict[str, Any]]):
    id = serializers.IntegerField()
    name = serializers.CharField()
    client_name = serializers.CharField()
    description = serializers.CharField()
    status = serializers.CharField()
    start_date = serializers.DateField(allow_null=True)
    end_date = serializers.DateField(allow_null=True)
    organization_name = serializers.CharField()
    generated_at = serializers.DateTimeField()
    findings = PortalFindingSerializer(many=True, read_only=True)
