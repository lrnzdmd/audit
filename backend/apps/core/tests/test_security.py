import pytest
from django.urls import reverse
from pytest_django.fixtures import Settings
from rest_framework.test import APIClient


def test_api_requires_authentication_by_default(settings: Settings) -> None:
    assert settings.REST_FRAMEWORK["DEFAULT_PERMISSION_CLASSES"] == [
        "rest_framework.permissions.IsAuthenticated"
    ]


def test_plain_http_is_redirected_to_https_when_enabled(settings: Settings) -> None:
    settings.SECURE_SSL_REDIRECT = True

    response = APIClient().get(reverse("health"))

    assert response.status_code == 301
    assert response["Location"].startswith("https://")


@pytest.mark.django_db
def test_security_headers_are_set() -> None:
    response = APIClient().get(reverse("health"))

    assert response["X-Content-Type-Options"] == "nosniff"
    assert response["X-Frame-Options"] == "DENY"
    assert response["Referrer-Policy"] == "same-origin"
