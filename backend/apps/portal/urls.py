from django.urls import path

from .views import ClientShareDetailView, ClientShareListCreateView

urlpatterns = [
    path("", ClientShareListCreateView.as_view(), name="client-share-list"),
    path("<int:share_id>/", ClientShareDetailView.as_view(), name="client-share-detail"),
]
