from collections.abc import Callable
from typing import Any

import pytest
from django.core.cache import cache
from django.urls import reverse
from rest_framework.test import APIClient
from rest_framework.throttling import ScopedRateThrottle

from apps.accounts.models import User

PASSWORD = "correct-horse-battery-staple"

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _clear_throttle_cache() -> None:
    cache.clear()


@pytest.fixture
def client() -> APIClient:
    return APIClient()


@pytest.fixture
def make_user() -> Callable[..., User]:
    def _make_user(**overrides: Any) -> User:
        fields: dict[str, Any] = {"email": "ada@example.com", "full_name": "Ada Lovelace"}
        fields.update(overrides)
        return User.objects.create_user(password=PASSWORD, **fields)

    return _make_user


def register(client: APIClient, **overrides: str) -> Any:
    payload = {"email": "ada@example.com", "full_name": "Ada Lovelace", "password": PASSWORD}
    payload.update(overrides)
    return client.post(reverse("auth-register"), payload, format="json")


def login(client: APIClient, email: str = "ada@example.com", password: str = PASSWORD) -> Any:
    return client.post(reverse("auth-login"), {"email": email, "password": password}, format="json")


# --- Registration --------------------------------------------------------------


def test_register_creates_user_and_logs_in(client: APIClient) -> None:
    response = register(client)

    assert response.status_code == 201
    assert response.json()["email"] == "ada@example.com"
    assert "password" not in response.json()
    assert client.get(reverse("auth-me")).status_code == 200


def test_register_normalizes_email_to_lowercase(client: APIClient) -> None:
    register(client, email="Ada@Example.COM")

    assert User.objects.get().email == "ada@example.com"


def test_register_rejects_duplicate_email_case_insensitively(
    client: APIClient, make_user: Callable[..., User]
) -> None:
    make_user()

    response = register(client, email="ADA@example.com")

    assert response.status_code == 400
    assert "email" in response.json()


@pytest.mark.parametrize(
    "password",
    ["short", "password1234", "12345678901234", "ada-lovelace-1"],
    ids=["too-short", "common", "numeric", "similar-to-name"],
)
def test_register_rejects_weak_passwords(client: APIClient, password: str) -> None:
    response = register(client, password=password)

    assert response.status_code == 400
    assert "password" in response.json()
    assert not User.objects.exists()


def test_password_is_hashed(client: APIClient) -> None:
    register(client)

    user = User.objects.get()
    assert user.password != PASSWORD
    assert user.check_password(PASSWORD)


# --- Login / logout ---------------------------------------------------------------


def test_login_with_valid_credentials(client: APIClient, make_user: Callable[..., User]) -> None:
    make_user()

    response = login(client)

    assert response.status_code == 200
    body = response.json()
    assert body["totp_required"] is False
    assert body["user"]["email"] == "ada@example.com"
    assert client.get(reverse("auth-me")).status_code == 200


def test_login_is_case_insensitive_on_email(
    client: APIClient, make_user: Callable[..., User]
) -> None:
    make_user()

    assert login(client, email="ADA@Example.com").status_code == 200


def test_wrong_password_and_unknown_email_get_the_same_error(
    client: APIClient, make_user: Callable[..., User]
) -> None:
    make_user()

    wrong_password = login(client, password="not-the-password")
    unknown_email = login(client, email="nobody@example.com")

    assert wrong_password.status_code == unknown_email.status_code == 400
    assert wrong_password.json() == unknown_email.json()


def test_inactive_user_cannot_log_in(client: APIClient, make_user: Callable[..., User]) -> None:
    make_user(is_active=False)

    assert login(client).status_code == 400


def test_login_rotates_the_session_key(client: APIClient, make_user: Callable[..., User]) -> None:
    make_user()
    client.get(reverse("auth-csrf"))
    session = client.session
    session["pre_login"] = True
    session.save()
    before = session.session_key

    login(client)

    assert client.session.session_key != before


def test_logout_ends_the_session(client: APIClient, make_user: Callable[..., User]) -> None:
    make_user()
    login(client)

    assert client.post(reverse("auth-logout")).status_code == 204
    assert client.get(reverse("auth-me")).status_code == 403


def test_me_requires_authentication(client: APIClient) -> None:
    assert client.get(reverse("auth-me")).status_code == 403


# --- CSRF ------------------------------------------------------------------------


def test_login_without_csrf_token_is_rejected(make_user: Callable[..., User]) -> None:
    make_user()
    client = APIClient(enforce_csrf_checks=True)

    assert login(client).status_code == 403


def test_register_without_csrf_token_is_rejected() -> None:
    client = APIClient(enforce_csrf_checks=True)

    assert register(client).status_code == 403
    assert not User.objects.exists()


def test_login_with_csrf_token_succeeds(make_user: Callable[..., User]) -> None:
    make_user()
    client = APIClient(enforce_csrf_checks=True)

    client.get(reverse("auth-csrf"))
    token = client.cookies["csrftoken"].value
    response = client.post(
        reverse("auth-login"),
        {"email": "ada@example.com", "password": PASSWORD},
        format="json",
        HTTP_X_CSRFTOKEN=token,
    )

    assert response.status_code == 200


def test_csrf_endpoint_sets_the_cookie(client: APIClient) -> None:
    response = client.get(reverse("auth-csrf"))

    assert response.status_code == 204
    assert "csrftoken" in response.cookies


def test_session_cookie_is_http_only(client: APIClient, make_user: Callable[..., User]) -> None:
    make_user()

    response = login(client)

    assert response.cookies["sessionid"]["httponly"]


# --- Throttling ----------------------------------------------------------------


def test_login_is_rate_limited(
    client: APIClient, make_user: Callable[..., User], monkeypatch: pytest.MonkeyPatch
) -> None:
    # DRF reads the rates once at import time, so patch the class, not settings.
    monkeypatch.setattr(ScopedRateThrottle, "THROTTLE_RATES", {"login": "3/min"})
    make_user()

    statuses = [login(client, password="wrong").status_code for _ in range(4)]

    assert statuses == [400, 400, 400, 429]
