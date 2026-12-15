from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from .models import ActivityLog


class ActivityLogSerializer(serializers.ModelSerializer[ActivityLog]):
    actor_name = serializers.SerializerMethodField()
    actor_email = serializers.SerializerMethodField()
    project_name = serializers.SerializerMethodField()

    class Meta:
        model = ActivityLog
        fields = (
            "id",
            "organization_id",
            "project_id",
            "project_name",
            "actor_id",
            "actor_name",
            "actor_email",
            "verb",
            "target_type",
            "target_id",
            "target_label",
            "changes",
            "created_at",
        )
        read_only_fields = fields

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_actor_name(self, obj: ActivityLog) -> str | None:
        return obj.actor.full_name if obj.actor else None

    @extend_schema_field(serializers.EmailField(allow_null=True))
    def get_actor_email(self, obj: ActivityLog) -> str | None:
        return obj.actor.email if obj.actor else None

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_project_name(self, obj: ActivityLog) -> str | None:
        return obj.project.name if obj.project else None
