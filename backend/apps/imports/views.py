import logging
from typing import Any, cast

from django.db import transaction
from django.db.models import QuerySet
from drf_spectacular.utils import extend_schema
from rest_framework import generics, status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.models import User
from apps.findings.views import ProjectScopedMixin
from apps.organizations.permissions import (
    IsOrganizationAuditorOrOwner,
    IsOrganizationOwner,
)

from .models import ScanImport
from .serializers import CreateScanImportSerializer, ScanImportSerializer
from .tasks import process_scan_import_task

logger = logging.getLogger(__name__)


def _enqueue_scan_import(scan_import_id: int) -> None:
    try:
        async_result = process_scan_import_task.delay(scan_import_id)
        if async_result and getattr(async_result, "id", None):
            ScanImport.objects.filter(pk=scan_import_id).update(
                celery_task_id=str(async_result.id)[:64]
            )
    except Exception:
        logger.exception("Failed to enqueue ScanImport %s to Celery broker", scan_import_id)
        ScanImport.objects.filter(pk=scan_import_id).update(
            status=ScanImport.Status.FAILED,
            error_message="Background worker queue is unavailable. Please try again.",
        )


class ScanImportListCreateView(
    ProjectScopedMixin,
    generics.ListCreateAPIView[ScanImport],
):
    serializer_class = ScanImportSerializer
    permission_classes = [IsAuthenticated, IsOrganizationAuditorOrOwner]
    parser_classes = [MultiPartParser, FormParser]

    def get_queryset(self) -> QuerySet[ScanImport]:
        if getattr(self, "swagger_fake_view", False):
            return ScanImport.objects.none()
        return ScanImport.objects.filter(project=self.project).select_related("uploaded_by")

    @extend_schema(request=CreateScanImportSerializer, responses={202: ScanImportSerializer})
    def post(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        serializer = CreateScanImportSerializer(
            data=request.data,
            context={
                "project": self.project,
                "user": cast(User, request.user),
                "request": request,
            },
        )
        serializer.is_valid(raise_exception=True)
        scan_import = serializer.save()
        import_id = scan_import.id
        transaction.on_commit(lambda: _enqueue_scan_import(import_id))
        # Refresh so eager test mode (where on_commit runs immediately outside
        # atomic blocks) reflects the latest state cleanly, while async broker
        # mode returns status="pending" with 202 Accepted.
        scan_import.refresh_from_db()
        return Response(ScanImportSerializer(scan_import).data, status=status.HTTP_202_ACCEPTED)


class ScanImportDetailView(
    ProjectScopedMixin,
    generics.RetrieveDestroyAPIView[ScanImport],
):
    serializer_class = ScanImportSerializer

    def get_permissions(self) -> list[BasePermission]:
        if self.request.method == "DELETE":
            return [IsAuthenticated(), IsOrganizationOwner()]
        return [IsAuthenticated(), IsOrganizationAuditorOrOwner()]

    def get_queryset(self) -> QuerySet[ScanImport]:
        if getattr(self, "swagger_fake_view", False):
            return ScanImport.objects.none()
        return ScanImport.objects.filter(project=self.project).select_related("uploaded_by")
