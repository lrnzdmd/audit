from django.urls import path

from .views import (
    CommentDetailView,
    CommentListCreateView,
    EvidenceDetailView,
    EvidenceDownloadView,
    EvidenceListCreateView,
    FindingDetailView,
    FindingListCreateView,
)

urlpatterns = [
    path("", FindingListCreateView.as_view(), name="finding-list"),
    path("<int:pk>/", FindingDetailView.as_view(), name="finding-detail"),
    path(
        "<int:finding_id>/comments/", CommentListCreateView.as_view(), name="finding-comment-list"
    ),
    path(
        "<int:finding_id>/comments/<int:pk>/",
        CommentDetailView.as_view(),
        name="finding-comment-detail",
    ),
    path(
        "<int:finding_id>/evidence/", EvidenceListCreateView.as_view(), name="finding-evidence-list"
    ),
    path(
        "<int:finding_id>/evidence/<int:pk>/",
        EvidenceDetailView.as_view(),
        name="finding-evidence-detail",
    ),
    path(
        "<int:finding_id>/evidence/<int:pk>/download/",
        EvidenceDownloadView.as_view(),
        name="finding-evidence-download",
    ),
]
