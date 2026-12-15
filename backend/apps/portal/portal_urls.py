from django.urls import path

from .views import PortalProjectView, PortalReportView

urlpatterns = [
    path("<str:token>/", PortalProjectView.as_view(), name="portal-project"),
    path("<str:token>/report/", PortalReportView.as_view(), name="portal-report"),
]
