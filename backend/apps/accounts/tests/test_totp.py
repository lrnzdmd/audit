from collections.abc import Callable
from typing import Any

import pyotp
import pytest
from django.core.cache import cache
from django.urls import reverse
from rest_framework.test import APIClient

from apps.accounts.models import TOTPDevice, User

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


def login(
    client: APIClient,
    email: str = "ada@example.com",
    password: str = PASSWORD,
) -> Any:
    return client.post(reverse("auth-login"), {"email": email, "password": password}, format="json")


def _authenticated_client(user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _enable_totp(user: User) -> tuple[str, list[str]]:
    """Run setup + confirm and return (secret, recovery_codes)."""
    client = _authenticated_client(user)
    setup = client.post(reverse("auth-totp-setup"))
    assert setup.status_code == 200
    secret = setup.json()["secret"]
    confirm = client.post(
        reverse("auth-totp-confirm"),
        {"code": pyotp.TOTP(secret).now()},
        format="json",
    )
    assert confirm.status_code == 200
    return secret, confirm.json()["recovery_codes"]


def _login_with_code(secret: str) -> tuple[APIClient, dict[str, Any]]:
    client = APIClient()
    first_step = login(client)
    assert first_step.status_code == 200
    body = first_step.json()
    assert body["totp_required"] is True
    verify = client.post(
        reverse("auth-totp-verify"),
        {"challenge": body["challenge"], "code": pyotp.TOTP(secret).now()},
        format="json",
    )
    assert verify.status_code == 200
    return client, verify.json()


# --- Setup and confirmation ------------------------------------------------------


def test_setup_requires_authentication(client: APIClient) -> None:
    assert client.post(reverse("auth-totp-setup")).status_code == 403


def test_setup_and_confirmation_enable_two_factor(
    make_user: Callable[..., User],
) -> None:
    user = make_user()
    client = _authenticated_client(user)

    setup = client.post(reverse("auth-totp-setup"))

    assert setup.status_code == 200
    payload = setup.json()
    assert payload["issuer"] == "Audit"
    assert payload["account"] == "ada@example.com"
    assert payload["otpauth_uri"].startswith("otpauth://totp/")
    secret = payload["secret"]

    device = TOTPDevice.objects.get(user=user)
    assert not device.is_confirmed
    assert secret not in device.secret  # encrypted at rest

    confirm = client.post(
        reverse("auth-totp-confirm"),
        {"code": pyotp.TOTP(secret).now()},
        format="json",
    )

    assert confirm.status_code == 200
    recovery_codes = confirm.json()["recovery_codes"]
    assert len(recovery_codes) == 10
    device.refresh_from_db()
    assert device.is_confirmed
    assert len(device.recovery_code_hashes) == 10
    assert all(code not in device.recovery_code_hashes for code in recovery_codes)

    me = client.get(reverse("auth-me"))
    assert me.status_code == 200
    assert me.json()["totp_enabled"] is True


def test_confirmation_rejects_an_invalid_code(make_user: Callable[..., User]) -> None:
    user = make_user()
    client = _authenticated_client(user)
    client.post(reverse("auth-totp-setup"))

    response = client.post(
        reverse("auth-totp-confirm"),
        {"code": "000000"},
        format="json",
    )

    assert response.status_code == 400
    assert "code" in response.json()
    assert not TOTPDevice.objects.get(user=user).is_confirmed


def test_setup_cannot_be_restarted_once_enabled(make_user: Callable[..., User]) -> None:
    user = make_user()
    _enable_totp(user)
    client = _authenticated_client(user)

    response = client.post(reverse("auth-totp-setup"))

    assert response.status_code == 400


# --- Login flow ------------------------------------------------------------------


def test_login_returns_a_challenge_and_verify_starts_the_session(
    make_user: Callable[..., User],
) -> None:
    user = make_user()
    secret, _codes = _enable_totp(user)

    client, body = _login_with_code(secret)

    assert body["totp_required"] is False
    assert body["user"]["email"] == "ada@example.com"
    assert body["user"]["totp_enabled"] is True
    assert client.get(reverse("auth-me")).status_code == 200


def test_password_step_alone_does_not_create_a_session(
    make_user: Callable[..., User],
) -> None:
    user = make_user()
    _enable_totp(user)

    client = APIClient()
    response = login(client)

    assert response.status_code == 200
    assert response.json()["totp_required"] is True
    assert "user" not in response.json()
    assert client.get(reverse("auth-me")).status_code == 403


def test_totp_code_cannot_be_replayed(make_user: Callable[..., User]) -> None:
    user = make_user()
    secret, _codes = _enable_totp(user)
    code = pyotp.TOTP(secret).now()

    first_client = APIClient()
    first_challenge = login(first_client).json()["challenge"]
    first_verify = first_client.post(
        reverse("auth-totp-verify"),
        {"challenge": first_challenge, "code": code},
        format="json",
    )
    assert first_verify.status_code == 200

    second_client = APIClient()
    second_challenge = login(second_client).json()["challenge"]
    replayed = second_client.post(
        reverse("auth-totp-verify"),
        {"challenge": second_challenge, "code": code},
        format="json",
    )

    assert replayed.status_code == 400
    assert "code" in replayed.json()


def test_invalid_challenge_is_rejected(make_user: Callable[..., User]) -> None:
    make_user()
    client = APIClient()

    response = client.post(
        reverse("auth-totp-verify"),
        {"challenge": "not-a-signed-challenge", "code": "123456"},
        format="json",
    )

    assert response.status_code == 400
    assert "challenge" in response.json()


def test_recovery_code_logs_in_once(make_user: Callable[..., User]) -> None:
    user = make_user()
    secret, recovery_codes = _enable_totp(user)
    assert secret

    client = APIClient()
    challenge = login(client).json()["challenge"]
    verify = client.post(
        reverse("auth-totp-verify"),
        {"challenge": challenge, "recovery_code": recovery_codes[0]},
        format="json",
    )

    assert verify.status_code == 200
    assert client.get(reverse("auth-me")).status_code == 200
    assert len(TOTPDevice.objects.get(user=user).recovery_code_hashes) == 9

    second_client = APIClient()
    second_challenge = login(second_client).json()["challenge"]
    reused = second_client.post(
        reverse("auth-totp-verify"),
        {"challenge": second_challenge, "recovery_code": recovery_codes[0]},
        format="json",
    )
    assert reused.status_code == 400
    assert "recovery_code" in reused.json()


# --- Disabling -------------------------------------------------------------------


def test_disable_requires_the_password_and_a_valid_code(
    make_user: Callable[..., User],
) -> None:
    user = make_user()
    secret, _codes = _enable_totp(user)
    client = _authenticated_client(user)
    code = pyotp.TOTP(secret).now()

    wrong_password = client.post(
        reverse("auth-totp-disable"),
        {"password": "not-the-password", "code": code},
        format="json",
    )
    assert wrong_password.status_code == 400
    assert "password" in wrong_password.json()

    wrong_code = client.post(
        reverse("auth-totp-disable"),
        {"password": PASSWORD, "code": "000000"},
        format="json",
    )
    assert wrong_code.status_code == 400
    assert "code" in wrong_code.json()

    disabled = client.post(
        reverse("auth-totp-disable"),
        {"password": PASSWORD, "code": code},
        format="json",
    )
    assert disabled.status_code == 204
    assert not TOTPDevice.objects.filter(user=user).exists()

    fresh_client = APIClient()
    response = login(fresh_client)
    assert response.json()["totp_required"] is False


def test_disable_accepts_a_recovery_code(make_user: Callable[..., User]) -> None:
    user = make_user()
    _secret, recovery_codes = _enable_totp(user)

    response = _authenticated_client(user).post(
        reverse("auth-totp-disable"),
        {"password": PASSWORD, "code": recovery_codes[2]},
        format="json",
    )

    assert response.status_code == 204
    assert not TOTPDevice.objects.filter(user=user).exists()
