from django.urls import path

from .views import FindingDetailView, FindingListCreateView

urlpatterns = [
    path("", FindingListCreateView.as_view(), name="finding-list"),
    path("<int:pk>/", FindingDetailView.as_view(), name="finding-detail"),
]
