from django.urls import path

from .views import ScanImportDetailView, ScanImportListCreateView

urlpatterns = [
    path("", ScanImportListCreateView.as_view(), name="scan-import-list"),
    path("<int:pk>/", ScanImportDetailView.as_view(), name="scan-import-detail"),
]
