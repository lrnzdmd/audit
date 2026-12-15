from typing import Any

from django.db.models import QuerySet
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import generics
from rest_framework.pagination import CursorPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response

from apps.organizations.permissions import (
    IsOrganizationAuditorOrOwner,
    OrganizationScopedMixin,
)

from .models import ActivityLog
from .serializers import ActivityLogSerializer


class ActivityCursorPagination(CursorPagination):
    page_size = 30
    page_size_query_param = "page_size"
    max_page_size = 100
    ordering = ("-created_at", "-id")


class OrganizationActivityListView(
    OrganizationScopedMixin,
    generics.ListAPIView[ActivityLog],
):
    serializer_class = ActivityLogSerializer
    permission_classes = [IsAuthenticated, IsOrganizationAuditorOrOwner]
    pagination_class = ActivityCursorPagination

    def get_queryset(self) -> QuerySet[ActivityLog]:
        if getattr(self, "swagger_fake_view", False):
            return ActivityLog.objects.none()
        queryset = ActivityLog.objects.filter(organization=self.organization).select_related(
            "actor",
            "project",
        )
        project_param = self.request.query_params.get("project_id", "").strip()
        if project_param.isdigit():
            queryset = queryset.filter(project_id=int(project_param))
        verb_param = self.request.query_params.get("verb", "").strip()
        if verb_param:
            queryset = queryset.filter(verb=verb_param)
        return queryset

    @extend_schema(
        parameters=[
            OpenApiParameter(
                name="project_id",
                type=OpenApiTypes.INT,
                required=False,
                description="Filter activity entries by project ID.",
            ),
            OpenApiParameter(
                name="verb",
                type=OpenApiTypes.STR,
                required=False,
                description=(
                    "Filter activity entries by event verb (e.g. 'finding.status_changed')."
                ),
            ),
        ]
    )
    def get(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        return super().get(request, *args, **kwargs)
