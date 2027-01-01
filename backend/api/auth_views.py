import re

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.utils.text import slugify
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2 import id_token
from rest_framework import serializers, status
from rest_framework.decorators import (
    api_view,
    permission_classes,
    throttle_classes,
)
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework_simplejwt.tokens import RefreshToken

from accounts.models import Organization
from api.permissions import ROLE_VIEWER


User = get_user_model()


class RegistrationThrottle(AnonRateThrottle):
    scope = "registration"


class GoogleAuthThrottle(AnonRateThrottle):
    scope = "google_auth"


class RegistrationSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    organization_name = serializers.CharField(max_length=200)
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    password_confirmation = serializers.CharField(
        write_only=True,
        trim_whitespace=False,
    )

    def validate_username(self, value):
        value = value.strip()
        try:
            for validator in User._meta.get_field("username").validators:
                validator(value)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(list(exc.messages)) from exc
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("That username is already in use.")
        return value

    def validate_email(self, value):
        value = value.strip().lower()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("An account with that email already exists.")
        return value

    def validate_organization_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Organization/site name is required.")
        return value

    def validate(self, attrs):
        if attrs["password"] != attrs["password_confirmation"]:
            raise serializers.ValidationError(
                {"password_confirmation": "Passwords do not match."}
            )
        candidate = User(
            username=attrs["username"],
            email=attrs["email"],
        )
        try:
            validate_password(attrs["password"], user=candidate)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(
                {"password": list(exc.messages)}
            ) from exc
        return attrs


def _unique_organization_slug(name):
    base = (slugify(name) or "aks-visionx")[:200]
    candidate = base
    suffix = 1
    while Organization.objects.filter(slug=candidate).exists():
        suffix += 1
        candidate = f"{base[:190]}-{suffix}"
    return candidate


def _issue_tokens(user):
    refresh = RefreshToken.for_user(user)
    return {
        "refresh": str(refresh),
        "access": str(refresh.access_token),
    }


def _request_metadata(request):
    return {
        "ip_address": request.META.get("REMOTE_ADDR"),
        "user_agent": request.META.get("HTTP_USER_AGENT", "")[:1000],
    }


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([RegistrationThrottle])
def register(request):
    serializer = RegistrationSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    values = serializer.validated_data

    try:
        with transaction.atomic():
            organization = Organization.objects.create(
                name=values["organization_name"],
                slug=_unique_organization_slug(values["organization_name"]),
            )
            user = User.objects.create_user(
                username=values["username"],
                email=values["email"],
                password=values["password"],
                organization=organization,
            )
            viewer_group, _ = Group.objects.get_or_create(name=ROLE_VIEWER)
            user.groups.add(viewer_group)
    except IntegrityError:
        return Response(
            {"detail": "That username or email is already in use."},
            status=status.HTTP_409_CONFLICT,
        )

    return Response(
        _issue_tokens(user),
        status=status.HTTP_201_CREATED,
    )


@api_view(["GET"])
@permission_classes([AllowAny])
def google_config(request):
    client_id = getattr(settings, "GOOGLE_CLIENT_ID", "")
    return Response(
        {
            "configured": bool(client_id),
            "client_id": client_id,
        }
    )


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([GoogleAuthThrottle])
def google_auth(request):
    client_id = getattr(settings, "GOOGLE_CLIENT_ID", "")
    if not client_id:
        return Response(
            {"detail": "Google sign-in is not configured for this installation."},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    credential = request.data.get("credential")
    if not isinstance(credential, str) or not credential:
        return Response(
            {"detail": "A Google credential is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        claims = id_token.verify_oauth2_token(
            credential,
            GoogleRequest(),
            client_id,
        )
    except (ValueError, GoogleAuthError):
        return Response(
            {"detail": "Google could not verify this sign-in. Please try again."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    subject = claims.get("sub")
    email = claims.get("email", "").strip().lower()
    if (
        not subject
        or not email
        or claims.get("email_verified") is not True
    ):
        return Response(
            {"detail": "Google sign-in requires a verified email address."},
            status=status.HTTP_403_FORBIDDEN,
        )

    try:
        with transaction.atomic():
            user = User.objects.select_for_update().filter(
                google_subject=subject,
            ).first()
            if user is None:
                user = User.objects.select_for_update().filter(
                    email__iexact=email,
                ).first()

            if user is not None:
                if not user.is_active:
                    return Response(
                        {"detail": "This account is disabled."},
                        status=status.HTTP_403_FORBIDDEN,
                    )
                if user.google_subject and user.google_subject != subject:
                    return Response(
                        {"detail": "This email is already linked to another Google account."},
                        status=status.HTTP_409_CONFLICT,
                    )
                user.google_subject = subject
                user.save(update_fields=["google_subject"])
            else:
                base_username = re.sub(
                    r"[^A-Za-z0-9@.+_-]",
                    "_",
                    email.split("@", 1)[0],
                )[:140] or "google_user"
                username = base_username
                suffix = 1
                while User.objects.filter(username__iexact=username).exists():
                    suffix += 1
                    suffix_text = str(suffix)
                    username = f"{base_username[:150 - len(suffix_text)]}{suffix_text}"

                display_name = claims.get("name") or email.split("@", 1)[0]
                organization_name = f"{display_name}'s workspace"[:200]
                organization = Organization.objects.create(
                    name=organization_name,
                    slug=_unique_organization_slug(organization_name),
                )
                user = User.objects.create_user(
                    username=username,
                    email=email,
                    password=None,
                    first_name=claims.get("given_name", "")[:150],
                    last_name=claims.get("family_name", "")[:150],
                    organization=organization,
                    google_subject=subject,
                )
                viewer_group, _ = Group.objects.get_or_create(name=ROLE_VIEWER)
                user.groups.add(viewer_group)
    except IntegrityError:
        return Response(
            {"detail": "This Google account could not be linked. Please try again."},
            status=status.HTTP_409_CONFLICT,
        )

    return Response(_issue_tokens(user), status=status.HTTP_200_OK)
