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

    class Meta:
        model = User
        fields = ("id", "email", "full_name", "date_joined", "memberships")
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
