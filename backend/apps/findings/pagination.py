from typing import Any

from django.db.models import QuerySet
from rest_framework.pagination import CursorPagination
from rest_framework.request import Request
from rest_framework.views import APIView

ORDERING_MAP: dict[str, tuple[str, str]] = {
    "-created_at": ("-created_at", "-id"),
    "created_at": ("created_at", "id"),
    "-updated_at": ("-updated_at", "-id"),
    "updated_at": ("updated_at", "id"),
    "-severity": ("-severity_rank", "-id"),
    "severity": ("severity_rank", "id"),
    "-cvss_score": ("-cvss_score_sort", "-id"),
    "cvss_score": ("cvss_score_sort", "id"),
    "title": ("title", "id"),
    "-title": ("-title", "-id"),
}

VALID_ORDERINGS = list(ORDERING_MAP.keys())


class FindingCursorPagination(CursorPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100
    ordering = ("-created_at", "-id")

    def get_ordering(
        self,
        request: Request,
        queryset: QuerySet[Any],
        view: APIView,
    ) -> tuple[str, ...]:
        raw = request.query_params.get("ordering", "").strip()
        return ORDERING_MAP.get(raw, ("-created_at", "-id"))
