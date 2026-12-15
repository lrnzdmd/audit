from django.urls import path

from .views import (
    CsrfView,
    LoginView,
    LogoutView,
    MeView,
    RegisterView,
    TOTPConfirmView,
    TOTPDisableView,
    TOTPSetupView,
    TOTPVerifyView,
)

urlpatterns = [
    path("csrf/", CsrfView.as_view(), name="auth-csrf"),
    path("register/", RegisterView.as_view(), name="auth-register"),
    path("login/", LoginView.as_view(), name="auth-login"),
    path("logout/", LogoutView.as_view(), name="auth-logout"),
    path("me/", MeView.as_view(), name="auth-me"),
    path("totp/setup/", TOTPSetupView.as_view(), name="auth-totp-setup"),
    path("totp/confirm/", TOTPConfirmView.as_view(), name="auth-totp-confirm"),
    path("totp/disable/", TOTPDisableView.as_view(), name="auth-totp-disable"),
    path("totp/verify/", TOTPVerifyView.as_view(), name="auth-totp-verify"),
]
