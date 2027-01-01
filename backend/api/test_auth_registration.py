from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import override_settings
from rest_framework.test import APITestCase

from accounts.models import Organization


User = get_user_model()


@override_settings(
    GOOGLE_CLIENT_ID="test-google-client.apps.googleusercontent.com",
    REST_FRAMEWORK={
        "DEFAULT_THROTTLE_RATES": {
            "registration": "100/hour",
            "google_auth": "100/hour",
        },
    },
)
class AuthRegistrationTests(APITestCase):
    def test_password_registration_creates_viewer_workspace_and_tokens(self):
        response = self.client.post(
            "/api/auth/register/",
            {
                "username": "new-viewer",
                "email": "viewer@example.com",
                "organization_name": "Example Site",
                "password": "Secure-test-password-2026",
                "password_confirmation": "Secure-test-password-2026",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertIn("access", response.data)
        self.assertIn("refresh", response.data)
        user = User.objects.get(username="new-viewer")
        self.assertEqual(user.organization.name, "Example Site")
        self.assertTrue(user.groups.filter(name="Viewer").exists())
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)

    def test_password_registration_rejects_mismatched_passwords(self):
        response = self.client.post(
            "/api/auth/register/",
            {
                "username": "new-viewer",
                "email": "viewer@example.com",
                "organization_name": "Example Site",
                "password": "Secure-test-password-2026",
                "password_confirmation": "a-different-password",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertFalse(User.objects.filter(username="new-viewer").exists())

    def test_password_registration_rejects_duplicate_email_case_insensitively(self):
        User.objects.create_user(
            username="existing",
            email="viewer@example.com",
            password="Secure-test-password-2026",
        )

        response = self.client.post(
            "/api/auth/register/",
            {
                "username": "another",
                "email": "VIEWER@example.com",
                "organization_name": "Another Site",
                "password": "Another-secure-password-2026",
                "password_confirmation": "Another-secure-password-2026",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)

    @patch("google.oauth2.id_token.verify_oauth2_token")
    def test_google_sign_in_rejects_unverified_email(self, verify_token):
        verify_token.return_value = {
            "sub": "google-user-1",
            "email": "unverified@example.com",
            "email_verified": False,
        }

        response = self.client.post(
            "/api/auth/google/",
            {"credential": "test-token"},
            format="json",
        )

        self.assertEqual(response.status_code, 403)
        self.assertFalse(User.objects.filter(email="unverified@example.com").exists())

    @patch("google.oauth2.id_token.verify_oauth2_token")
    def test_google_sign_in_creates_verified_viewer_account(self, verify_token):
        verify_token.return_value = {
            "sub": "google-user-2",
            "email": "verified@example.com",
            "email_verified": True,
            "name": "Verified User",
            "given_name": "Verified",
            "family_name": "User",
        }

        response = self.client.post(
            "/api/auth/google/",
            {"credential": "test-token"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertIn("access", response.data)
        user = User.objects.get(email="verified@example.com")
        self.assertEqual(user.google_subject, "google-user-2")
        self.assertEqual(user.first_name, "Verified")
        self.assertTrue(user.groups.filter(name="Viewer").exists())
        self.assertIsNotNone(user.organization_id)

    @patch("google.oauth2.id_token.verify_oauth2_token")
    def test_google_verified_email_links_existing_user_and_preserves_workspace(
        self,
        verify_token,
    ):
        organization = Organization.objects.create(
            name="Existing Site",
            slug="existing-site",
        )
        user = User.objects.create_user(
            username="existing",
            email="link@example.com",
            password="Secure-test-password-2026",
            organization=organization,
        )
        verify_token.return_value = {
            "sub": "google-user-3",
            "email": "link@example.com",
            "email_verified": True,
        }

        response = self.client.post(
            "/api/auth/google/",
            {"credential": "test-token"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        user.refresh_from_db()
        self.assertEqual(user.google_subject, "google-user-3")
        self.assertEqual(user.organization_id, organization.id)
        self.assertEqual(User.objects.count(), 1)

    def test_google_config_reports_disabled_when_client_id_is_blank(self):
        with override_settings(GOOGLE_CLIENT_ID=""):
            response = self.client.get("/api/auth/google/config/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, {"configured": False, "client_id": ""})

    def test_google_config_returns_the_public_client_id(self):
        response = self.client.get("/api/auth/google/config/")

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["configured"])
        self.assertEqual(
            response.data["client_id"],
            "test-google-client.apps.googleusercontent.com",
        )

    def test_google_auth_reports_missing_client_configuration(self):
        with override_settings(GOOGLE_CLIENT_ID=""):
            response = self.client.post(
                "/api/auth/google/",
                {"credential": "test-token"},
                format="json",
            )

        self.assertEqual(response.status_code, 503)
