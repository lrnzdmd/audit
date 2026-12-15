"""TOTP generation, encryption, replay protection and recovery codes."""

import base64
import hashlib
import secrets
import time

import pyotp
from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.utils.crypto import constant_time_compare, salted_hmac

from .models import TOTPDevice, User

ISSUER = "Audit"
CHALLENGE_SALT = "accounts.totp.login"
CHALLENGE_MAX_AGE_SECONDS = 300
RECOVERY_CODE_COUNT = 10
_RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def _fernet() -> Fernet:
    # Deriving the key from SECRET_KEY keeps deployment configuration to one secret.
    key = base64.urlsafe_b64encode(hashlib.sha256(settings.SECRET_KEY.encode()).digest())
    return Fernet(key)


def encrypt_secret(secret: str) -> str:
    return _fernet().encrypt(secret.encode()).decode()


def decrypt_secret(token: str) -> str | None:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken, ValueError:
        return None


def generate_secret() -> str:
    return pyotp.random_base32()


def provisioning_uri(secret: str, email: str) -> str:
    return pyotp.TOTP(secret).provisioning_uri(name=email, issuer_name=ISSUER)


def has_confirmed_device(user: User) -> bool:
    return TOTPDevice.objects.filter(user=user, confirmed_at__isnull=False).exists()


def verify_code(device: TOTPDevice, code: str, *, consume: bool = True) -> bool:
    """Verify a TOTP code.

    With `consume=True` (sign-in) a counter can only be used once, so a captured
    code cannot be replayed. Setup and disable do not burn a code because no new
    session is created by those actions.
    """
    normalized = code.strip().replace(" ", "")
    if len(normalized) != 6 or not normalized.isdigit():
        return False

    secret = decrypt_secret(device.secret)
    if secret is None:
        return False

    totp = pyotp.TOTP(secret)
    current_counter = int(time.time()) // 30
    for counter in (current_counter, current_counter - 1, current_counter + 1):
        if consume and counter <= device.last_used_counter:
            continue
        if constant_time_compare(totp.generate_otp(counter), normalized):
            if not consume:
                return True
            TOTPDevice.objects.filter(pk=device.pk, last_used_counter__lt=counter).update(
                last_used_counter=counter
            )
            device.last_used_counter = counter
            return True
    return False


def generate_recovery_codes(count: int = RECOVERY_CODE_COUNT) -> list[str]:
    codes: list[str] = []
    for _ in range(count):
        first = "".join(secrets.choice(_RECOVERY_ALPHABET) for _ in range(5))
        second = "".join(secrets.choice(_RECOVERY_ALPHABET) for _ in range(5))
        codes.append(f"{first}-{second}")
    return codes


def _hash_recovery_code(code: str) -> str:
    return salted_hmac(
        "accounts.totp.recovery",
        normalize_recovery_code(code),
        algorithm="sha256",
    ).hexdigest()


def hash_recovery_codes(codes: list[str]) -> list[str]:
    return [_hash_recovery_code(code) for code in codes]


def normalize_recovery_code(code: str) -> str:
    return "".join(character for character in code.upper() if character.isalnum())


def consume_recovery_code(device: TOTPDevice, code: str) -> bool:
    """One-time use: a matching recovery code is removed from the device."""
    normalized = normalize_recovery_code(code)
    if not normalized:
        return False
    candidate = _hash_recovery_code(normalized)
    for index, hashed in enumerate(device.recovery_code_hashes):
        if constant_time_compare(candidate, hashed):
            remaining = list(device.recovery_code_hashes)
            remaining.pop(index)
            device.recovery_code_hashes = remaining
            device.save(update_fields=["recovery_code_hashes", "updated_at"])
            return True
    return False
