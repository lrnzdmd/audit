from django.urls import path

from .views import ProjectReportView

urlpatterns = [
    path("", ProjectReportView.as_view(), name="project-report"),
]
