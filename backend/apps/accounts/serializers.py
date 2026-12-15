from typing import Any

from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError
from rest_framework import serializers

from apps.organizations.serializers import UserMembershipSummarySerializer

from .models import User


class UserSerializer(serializers.ModelSerializer[User]):
    memberships = UserMembershipSummarySerializer(many=True, read_only=True)
    totp_enabled = serializers.BooleanField(read_only=True)

    class Meta:
        model = User
        fields = ("id", "email", "full_name", "date_joined", "totp_enabled", "memberships")
        read_only_fields = fields


class RegisterSerializer(serializers.Serializer[User]):
    email = serializers.EmailField(max_length=254)
    full_name = serializers.CharField(max_length=150, trim_whitespace=True)
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)

    def validate_email(self, value: str) -> str:
        email = value.lower()
        if User.objects.filter(email=email).exists():
            raise serializers.ValidationError("An account with this email already exists.")
        return email

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        # Run Django's password validators against the would-be user, so that
        # "similar to your email/name" checks work before the user exists.
        candidate = User(email=attrs["email"], full_name=attrs["full_name"])
        try:
            validate_password(attrs["password"], user=candidate)
        except DjangoValidationError as error:
            raise serializers.ValidationError({"password": list(error.messages)}) from error
        return attrs

    def create(self, validated_data: dict[str, Any]) -> User:
        try:
            return User.objects.create_user(**validated_data)
        except IntegrityError as error:
            # Two concurrent sign-ups with the same email: the DB constraint wins.
            raise serializers.ValidationError(
                {"email": ["An account with this email already exists."]}
            ) from error


class LoginSerializer(serializers.Serializer[User]):
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)

    default_error_messages = {
        # Same message for unknown email and wrong password: no account enumeration.
        "invalid_credentials": "Invalid email or password.",
    }

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        user = authenticate(
            request=self.context.get("request"),
            username=attrs["email"].lower(),
            password=attrs["password"],
        )
        if user is None:
            self.fail("invalid_credentials")
        attrs["user"] = user
        return attrs


class LoginResponseSerializer(serializers.Serializer[dict[str, Any]]):
    totp_required = serializers.BooleanField()
    challenge = serializers.CharField(required=False)
    user = UserSerializer(required=False)


class TOTPSetupSerializer(serializers.Serializer[dict[str, Any]]):
    secret = serializers.CharField()
    otpauth_uri = serializers.CharField()
    issuer = serializers.CharField()
    account = serializers.EmailField()


class TOTPConfirmResponseSerializer(serializers.Serializer[dict[str, Any]]):
    recovery_codes = serializers.ListField(child=serializers.CharField())


class TOTPCodeSerializer(serializers.Serializer[dict[str, Any]]):
    code = serializers.CharField(min_length=6, max_length=6)


class TOTPDisableSerializer(serializers.Serializer[dict[str, Any]]):
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)
    code = serializers.CharField(min_length=6, max_length=32)


class TOTPVerifySerializer(serializers.Serializer[dict[str, Any]]):
    challenge = serializers.CharField()
    code = serializers.CharField(required=False, allow_blank=True, max_length=8)
    recovery_code = serializers.CharField(required=False, allow_blank=True, max_length=32)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if not attrs.get("code") and not attrs.get("recovery_code"):
            raise serializers.ValidationError(
                {"code": ["Enter an authenticator code or a recovery code."]}
            )
        return attrs
