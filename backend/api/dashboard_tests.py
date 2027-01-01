from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import Organization
from api.permissions import ROLE_VIEWER
from cameras.models import Camera
from recordings.models import Recording


User = get_user_model()


class DashboardRecordingOrganizationTests(TestCase):
    def setUp(self):
        self.organization = Organization.objects.create(
            name="Dashboard Test Organization",
            slug="dashboard-test-organization",
        )
        self.other_organization = Organization.objects.create(
            name="Other Test Organization",
            slug="other-test-organization",
        )

        viewer_group, _ = Group.objects.get_or_create(name=ROLE_VIEWER)
        self.viewer = User.objects.create_user(
            username="dashboard-viewer",
            password="Secure-test-password-2026",
            organization=self.organization,
        )
        self.viewer.groups.add(viewer_group)

        self.camera = Camera.objects.create(
            organization=self.organization,
            name="Dashboard Test Camera",
        )
        self.recording = Recording.objects.create(
            camera=self.camera,
            file_path="recordings/dashboard-test.mp4",
            file_name="dashboard-test.mp4",
            started_at=timezone.now(),
        )

        other_camera = Camera.objects.create(
            organization=self.other_organization,
            name="Other Organization Camera",
        )
        self.other_recording = Recording.objects.create(
            camera=other_camera,
            file_path="recordings/other-test.mp4",
            file_name="other-test.mp4",
            started_at=timezone.now(),
        )

        self.client = APIClient()
        self.client.force_authenticate(user=self.viewer)

    def test_dashboard_summary_returns_recordings_scoped_by_camera_organization(
        self,
    ):
        response = self.client.get("/api/dashboard/summary/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["counts"]["recordings"], 1)

    def test_recording_detections_check_camera_organization(self):
        response = self.client.get(
            f"/api/recordings/{self.recording.id}/ai-detections/"
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["recording_id"], self.recording.id)
        self.assertEqual(response.data["detections"], [])

    def test_recording_detections_cannot_access_another_organization(self):
        response = self.client.get(
            f"/api/recordings/{self.other_recording.id}/ai-detections/"
        )

        self.assertEqual(response.status_code, 404)
