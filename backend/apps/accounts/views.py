from typing import Any, cast

from django.contrib.auth import login, logout
from django.core import signing
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.authentication import SessionAuthentication
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import TOTPDevice, User
from .serializers import (
    LoginResponseSerializer,
    LoginSerializer,
    RegisterSerializer,
    TOTPCodeSerializer,
    TOTPConfirmResponseSerializer,
    TOTPDisableSerializer,
    TOTPSetupSerializer,
    TOTPVerifySerializer,
    UserSerializer,
)
from .totp import (
    CHALLENGE_MAX_AGE_SECONDS,
    CHALLENGE_SALT,
    ISSUER,
    consume_recovery_code,
    encrypt_secret,
    generate_recovery_codes,
    generate_secret,
    has_confirmed_device,
    hash_recovery_codes,
    provisioning_uri,
    verify_code,
)


class CsrfEnforcedView(APIView):
    """Enforce CSRF even for anonymous requests.

    DRF's SessionAuthentication only checks CSRF for authenticated users, which
    leaves login and registration open to login-CSRF. These views check it always.
    """

    def initial(self, request: Request, *args: Any, **kwargs: Any) -> None:
        super().initial(request, *args, **kwargs)
        SessionAuthentication().enforce_csrf(request)


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfView(APIView):
    """Sets the CSRF cookie. The SPA calls this once before its first unsafe request."""

    permission_classes = [AllowAny]

    @extend_schema(responses={204: None})
    def get(self, request: Request) -> Response:
        return Response(status=status.HTTP_204_NO_CONTENT)


class RegisterView(CsrfEnforcedView):
    permission_classes = [AllowAny]
    throttle_scope = "register"

    @extend_schema(request=RegisterSerializer, responses={201: UserSerializer})
    def post(self, request: Request) -> Response:
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        login(request._request, user, backend="django.contrib.auth.backends.ModelBackend")
        return Response(UserSerializer(user).data, status=status.HTTP_201_CREATED)


class LoginView(CsrfEnforcedView):
    permission_classes = [AllowAny]
    throttle_scope = "login"

    @extend_schema(request=LoginSerializer, responses={200: LoginResponseSerializer})
    def post(self, request: Request) -> Response:
        serializer = LoginSerializer(data=request.data, context={"request": request._request})
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user"]
        if has_confirmed_device(user):
            # Do not create a session yet: the signed challenge proves the password
            # step succeeded and expires quickly.
            challenge = signing.dumps({"uid": user.pk}, salt=CHALLENGE_SALT, compress=True)
            payload = {"totp_required": True, "challenge": challenge}
            return Response(LoginResponseSerializer(payload).data)
        # login() rotates the session key and the CSRF token (no session fixation).
        login(request._request, user)
        payload = {"totp_required": False, "user": UserSerializer(user).data}
        return Response(LoginResponseSerializer(payload).data)


class TOTPSetupView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "totp_setup"

    @extend_schema(request=None, responses={200: TOTPSetupSerializer})
    def post(self, request: Request) -> Response:
        user = cast(User, request.user)
        device = TOTPDevice.objects.filter(user=user).first()
        if device is not None and device.is_confirmed:
            raise ValidationError(
                {"detail": "Two-factor authentication is already enabled for this account."}
            )

        secret = generate_secret()
        if device is None:
            device = TOTPDevice(user=user, secret=encrypt_secret(secret))
        else:
            device.secret = encrypt_secret(secret)
            device.confirmed_at = None
            device.last_used_counter = 0
            device.recovery_code_hashes = []
        device.save()

        payload = {
            "secret": secret,
            "otpauth_uri": provisioning_uri(secret, user.email),
            "issuer": ISSUER,
            "account": user.email,
        }
        return Response(TOTPSetupSerializer(payload).data)


class TOTPConfirmView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "totp"

    @extend_schema(request=TOTPCodeSerializer, responses={200: TOTPConfirmResponseSerializer})
    def post(self, request: Request) -> Response:
        user = cast(User, request.user)
        serializer = TOTPCodeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        device = TOTPDevice.objects.filter(user=user).first()
        if device is None or device.is_confirmed:
            raise ValidationError({"detail": "Start two-factor setup before confirming it."})
        if not verify_code(device, serializer.validated_data["code"], consume=False):
            raise ValidationError(
                {"code": ["That code is not valid. Check your authenticator clock and try again."]}
            )

        recovery_codes = generate_recovery_codes()
        device.confirmed_at = timezone.now()
        device.recovery_code_hashes = hash_recovery_codes(recovery_codes)
        device.save(update_fields=["confirmed_at", "recovery_code_hashes", "updated_at"])
        return Response(TOTPConfirmResponseSerializer({"recovery_codes": recovery_codes}).data)


class TOTPDisableView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "totp"

    @extend_schema(request=TOTPDisableSerializer, responses={204: None})
    def post(self, request: Request) -> Response:
        user = cast(User, request.user)
        serializer = TOTPDisableSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not user.check_password(serializer.validated_data["password"]):
            raise ValidationError({"password": ["Incorrect password."]})

        device = TOTPDevice.objects.filter(user=user, confirmed_at__isnull=False).first()
        if device is None:
            raise ValidationError({"detail": "Two-factor authentication is not enabled."})

        code = serializer.validated_data["code"]
        if not verify_code(device, code, consume=False) and not consume_recovery_code(device, code):
            raise ValidationError({"code": ["Invalid authentication or recovery code."]})
        device.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class TOTPVerifyView(CsrfEnforcedView):
    permission_classes = [AllowAny]
    throttle_scope = "totp"

    @extend_schema(request=TOTPVerifySerializer, responses={200: LoginResponseSerializer})
    def post(self, request: Request) -> Response:
        serializer = TOTPVerifySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            payload = signing.loads(
                serializer.validated_data["challenge"],
                salt=CHALLENGE_SALT,
                max_age=CHALLENGE_MAX_AGE_SECONDS,
            )
        except (signing.BadSignature, signing.SignatureExpired) as error:
            raise ValidationError(
                {"challenge": ["This sign-in challenge is invalid or has expired."]}
            ) from error

        uid = payload.get("uid") if isinstance(payload, dict) else None
        user = User.objects.filter(pk=uid, is_active=True).first() if isinstance(uid, int) else None
        device = (
            TOTPDevice.objects.filter(user=user, confirmed_at__isnull=False).first()
            if user is not None
            else None
        )
        if user is None or device is None:
            raise ValidationError(
                {"challenge": ["This sign-in challenge is invalid or has expired."]}
            )

        code = serializer.validated_data.get("code", "")
        if code:
            valid = verify_code(device, code)
            field = "code"
        else:
            valid = consume_recovery_code(device, serializer.validated_data["recovery_code"])
            field = "recovery_code"
        if not valid:
            raise ValidationError({field: ["Invalid authentication code."]})

        login(request._request, user)
        payload = {"totp_required": False, "user": UserSerializer(user).data}
        return Response(LoginResponseSerializer(payload).data)


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=None, responses={204: None})
    def post(self, request: Request) -> Response:
        logout(request._request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: UserSerializer})
    def get(self, request: Request) -> Response:
        # IsAuthenticated guarantees a real user here.
        user = User.objects.prefetch_related("memberships__organization").get(
            pk=cast(User, request.user).pk
        )
        return Response(UserSerializer(user).data)
