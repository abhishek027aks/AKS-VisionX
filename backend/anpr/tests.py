from datetime import timedelta
from types import SimpleNamespace

import numpy as np
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import Organization
from api.permissions import ROLE_OPERATOR, ROLE_VIEWER
from cameras.models import Camera
from events.models import VehicleProfile

from .models import PlateRead
from .services import find_plate_candidates, normalize_indian_plate, save_plate_candidates


User = get_user_model()


class IndianPlateOCRTests(TestCase):
    def test_normalizes_indian_registration_formats(self):
        self.assertEqual(
            normalize_indian_plate("up 32 ab 1234"),
            "UP32AB1234",
        )
        self.assertEqual(
            normalize_indian_plate("22 BH 1234 AA"),
            "22BH1234AA",
        )

    def test_rejects_non_indian_or_incomplete_text(self):
        self.assertIsNone(normalize_indian_plate("CAR"))
        self.assertIsNone(normalize_indian_plate("AB12CD123"))

    def test_reads_plate_only_from_vehicle_detection_and_validates_text(self):
        class FakeReader:
            def readtext(self, image, **kwargs):
                return [
                    ([[1, 2], [40, 2], [40, 12], [1, 12]], "UP 32 AB 1234", 0.92),
                    ([[1, 15], [20, 15], [20, 20], [1, 20]], "PARKING", 0.99),
                ]

        vehicle = SimpleNamespace(
            object_type="VEHICLE",
            bbox_x=0.1,
            bbox_y=0.1,
            bbox_width=0.6,
            bbox_height=0.5,
            tracking_id="track-1",
        )
        person = SimpleNamespace(
            object_type="PERSON",
            bbox_x=0,
            bbox_y=0,
            bbox_width=1,
            bbox_height=1,
            tracking_id="person-1",
        )

        candidates = find_plate_candidates(
            np.zeros((200, 300, 3), dtype=np.uint8),
            [vehicle, person],
            FakeReader(),
        )

        self.assertEqual(len(candidates), 1)
        self.assertEqual(candidates[0]["plate_number"], "UP32AB1234")
        self.assertEqual(candidates[0]["tracking_id"], "track-1")


class PlateReadPersistenceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.organization = Organization.objects.create(
            name="ANPR Test Organization",
            slug="anpr-test-organization",
        )
        cls.camera = Camera.objects.create(
            organization=cls.organization,
            name="ANPR Test Camera",
            connection_type=Camera.ConnectionType.RTSP,
            host="192.0.2.10",
        )

    def test_repeated_plate_updates_one_record(self):
        first_seen = timezone.now()
        candidate = {
            "plate_number": "UP32AB1234",
            "confidence": 0.92,
            "tracking_id": "track-1",
            "vehicle_bbox": {"x": 0.1},
            "plate_bbox": {"x": 0.2},
        }

        first = save_plate_candidates(
            self.camera,
            [candidate],
            occurred_at=first_seen,
        )[0]
        second = save_plate_candidates(
            self.camera,
            [candidate],
            occurred_at=first_seen + timedelta(seconds=2),
        )[0]

        self.assertEqual(first.id, second.id)
        self.assertEqual(PlateRead.objects.count(), 1)
        self.assertEqual(second.first_seen_at, first_seen)
        self.assertGreater(second.last_seen_at, first_seen)


class PlateReadReviewAPITests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.organization = Organization.objects.create(
            name="ANPR Review Organization",
            slug="anpr-review-organization",
        )
        cls.operator_group = Group.objects.create(name=ROLE_OPERATOR)
        cls.viewer_group = Group.objects.create(name=ROLE_VIEWER)
        cls.operator = User.objects.create_user(
            username="anpr_operator",
            password="test-password",
        )
        cls.operator.organization = cls.organization
        cls.operator.save(update_fields=["organization"])
        cls.operator.groups.add(cls.operator_group)
        cls.viewer = User.objects.create_user(
            username="anpr_viewer",
            password="test-password",
        )
        cls.viewer.organization = cls.organization
        cls.viewer.save(update_fields=["organization"])
        cls.viewer.groups.add(cls.viewer_group)
        cls.camera = Camera.objects.create(
            organization=cls.organization,
            created_by=cls.operator,
            name="ANPR Review Camera",
            connection_type=Camera.ConnectionType.RTSP,
            host="192.0.2.11",
        )
        cls.plate_read = PlateRead.objects.create(
            organization=cls.organization,
            camera=cls.camera,
            plate_number="UP32AB1234",
            confidence="0.9200",
            first_seen_at=timezone.now(),
            last_seen_at=timezone.now(),
        )

    def test_operator_confirms_plate_and_creates_vehicle_profile(self):
        client = APIClient()
        client.force_authenticate(self.operator)

        response = client.post(
            f"/api/anpr/reads/{self.plate_read.id}/review/",
            {"decision": "CONFIRM"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], PlateRead.Status.CONFIRMED)
        self.assertTrue(
            VehicleProfile.objects.filter(
                organization=self.organization,
                registration_number="UP32AB1234",
            ).exists()
        )

    def test_viewer_cannot_confirm_plate(self):
        client = APIClient()
        client.force_authenticate(self.viewer)

        response = client.post(
            f"/api/anpr/reads/{self.plate_read.id}/review/",
            {"decision": "CONFIRM"},
            format="json",
        )

        self.assertEqual(response.status_code, 403)
