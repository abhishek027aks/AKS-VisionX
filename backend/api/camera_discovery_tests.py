import socket
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import numpy as np
from django.contrib.auth.models import Group
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Organization, User
from api.permissions import ROLE_OPERATOR, ROLE_VIEWER
from cameras.connection_discovery import (
    CameraDiscoveryError,
    _parse_probe_response,
    discover_local_cameras,
    discover_network_cameras,
    discover_onvif_cameras,
    discover_onvif_stream,
    find_working_rtsp_stream,
)
from cameras.models import Camera, CameraStream
from streaming.camera_stream_service import CameraStream as VideoCameraStream


ONVIF_RESPONSE = b"""<?xml version="1.0"?>
<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope"
 xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing"
 xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery">
 <e:Body><d:ProbeMatches><d:ProbeMatch>
  <a:EndpointReference><a:Address>urn:uuid:camera-1</a:Address></a:EndpointReference>
  <d:XAddrs>http://192.168.1.20:8080/onvif/device_service</d:XAddrs>
  <d:Scopes>onvif://www.onvif.org/name/Front%20Door
   onvif://www.onvif.org/hardware/Model-X
   onvif://www.onvif.org/manufacturer/Camera%20Co</d:Scopes>
 </d:ProbeMatch></d:ProbeMatches></e:Body>
</e:Envelope>"""


class CameraDiscoveryServiceTests(TestCase):
    def test_onvif_response_reports_device_metadata_without_credentials(self):
        device = _parse_probe_response(ONVIF_RESPONSE)

        self.assertEqual(device["host"], "192.168.1.20")
        self.assertEqual(device["port"], 8080)
        self.assertEqual(device["name"], "Front Door")
        self.assertEqual(device["model"], "Model-X")
        self.assertEqual(device["manufacturer"], "Camera Co")
        self.assertNotIn("username", device)
        self.assertNotIn("password", device)

    def test_onvif_discovery_deduplicates_devices(self):
        class FakeSocket:
            def __init__(self, *_args):
                self.responses = [ONVIF_RESPONSE, ONVIF_RESPONSE]

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def setsockopt(self, *_args):
                return None

            def settimeout(self, _timeout):
                return None

            def sendto(self, *_args):
                return None

            def recvfrom(self, _size):
                if self.responses:
                    return self.responses.pop(), ("192.168.1.20", 3702)
                raise socket.timeout()

        with patch("cameras.connection_discovery.socket.socket", FakeSocket):
            devices = discover_onvif_cameras(timeout=0.25)

        self.assertEqual(len(devices), 1)

    @patch("cv2.VideoCapture")
    def test_local_discovery_returns_only_devices_that_produce_frames(self, capture_factory):
        available = MagicMock()
        available.isOpened.return_value = True
        available.read.return_value = (True, np.zeros((720, 1280, 3), dtype=np.uint8))

        unavailable = MagicMock()
        unavailable.isOpened.return_value = False

        capture_factory.side_effect = [available, unavailable]

        devices = discover_local_cameras(max_devices=2)

        self.assertEqual(len(devices), 1)
        self.assertEqual(devices[0]["stream_url"], "local://0")
        self.assertEqual(devices[0]["width"], 1280)
        self.assertEqual(devices[0]["height"], 720)
        available.release.assert_called_once()
        unavailable.release.assert_called_once()

    def test_onvif_stream_resolution_rejects_public_hosts(self):
        with self.assertRaises(CameraDiscoveryError):
            discover_onvif_stream(
                "example.com",
                80,
                "operator",
                "secret",
            )

    @patch("cameras.connection_discovery._probe_rtsp_port")
    @patch("psutil.net_if_stats")
    @patch("psutil.net_if_addrs")
    def test_network_search_only_scans_the_active_private_subnet(
        self,
        interface_addresses,
        interface_stats,
        probe,
    ):
        interface_addresses.return_value = {
            "Ethernet": [
                SimpleNamespace(
                    family=socket.AF_INET,
                    address="192.168.12.2",
                    netmask="255.255.255.252",
                )
            ],
            "Public": [
                SimpleNamespace(
                    family=socket.AF_INET,
                    address="8.8.8.8",
                    netmask="255.255.255.0",
                )
            ],
        }
        interface_stats.return_value = {
            "Ethernet": SimpleNamespace(isup=True),
            "Public": SimpleNamespace(isup=True),
        }
        probe.return_value = None

        result = discover_network_cameras()

        self.assertEqual(result["networks_scanned"], ["192.168.12.0/30"])
        self.assertEqual(result["devices"], [])
        self.assertEqual(probe.call_count, 3)
        self.assertTrue(
            all(call.args[0].startswith("192.168.12.") for call in probe.call_args_list)
        )

    @patch("cameras.connection_discovery._is_rtsp_port_reachable", return_value=True)
    @patch("cv2.VideoCapture")
    def test_stream_path_finder_returns_only_a_path_that_yields_a_frame(
        self,
        capture_factory,
        _port_reachable,
    ):
        first = MagicMock()
        first.isOpened.return_value = False
        second = MagicMock()
        second.isOpened.return_value = True
        second.read.return_value = (
            True,
            np.zeros((480, 640, 3), dtype=np.uint8),
        )
        capture_factory.side_effect = [first, second]

        result = find_working_rtsp_stream(
            "192.168.12.10",
            554,
            "viewer",
            "secret",
        )

        self.assertEqual(
            result,
            {
                "stream_url": "rtsp://192.168.12.10:554/cam/realmonitor?channel=1&subtype=0",
                "width": 640,
                "height": 480,
            },
        )
        first.release.assert_called_once()
        second.release.assert_called_once()
        first.open.assert_called_once()
        second.open.assert_called_once()
        self.assertIn("viewer:secret@", second.open.call_args.args[0])
        self.assertIn(900, second.open.call_args.args[2])

    @patch("cameras.connection_discovery._is_rtsp_port_reachable", return_value=False)
    @patch("cv2.VideoCapture")
    def test_stream_path_finder_fails_fast_when_rtsp_port_is_unreachable(
        self,
        capture_factory,
        _port_reachable,
    ):
        with self.assertRaisesRegex(CameraDiscoveryError, "No RTSP service responded"):
            find_working_rtsp_stream("192.168.12.10", 554)

        capture_factory.assert_not_called()

    @patch("onvif.ONVIFCamera")
    @patch("zeep.transports.Transport")
    def test_onvif_stream_resolution_removes_embedded_credentials(
        self,
        _transport,
        onvif_camera,
    ):
        media = onvif_camera.return_value.create_media_service.return_value
        media.GetProfiles.return_value = [MagicMock(token="profile-1")]
        media.create_type.return_value = MagicMock()
        media.GetStreamUri.return_value.Uri = (
            "rtsp://operator:secret@192.168.1.20/live?token=private&channel=1"
        )

        stream_url = discover_onvif_stream(
            "192.168.1.20",
            80,
            "operator",
            "secret",
        )

        self.assertEqual(stream_url, "rtsp://192.168.1.20/live?channel=1")
        onvif_camera.assert_called_once()

    def test_local_camera_source_is_normalized_to_device_index(self):
        stream = VideoCameraStream("local://7")

        self.assertEqual(stream.source, 7)


class CameraDiscoveryAPITests(TestCase):
    def setUp(self):
        self.organization = Organization.objects.create(
            name="Camera Discovery Organization",
            slug="camera-discovery-organization",
        )
        self.operator_group = Group.objects.create(name=ROLE_OPERATOR)
        self.viewer_group = Group.objects.create(name=ROLE_VIEWER)
        self.operator = User.objects.create_user(
            username="camera_discovery_operator",
            password="test-password",
            organization=self.organization,
        )
        self.operator.groups.add(self.operator_group)
        self.viewer = User.objects.create_user(
            username="camera_discovery_viewer",
            password="test-password",
            organization=self.organization,
        )
        self.viewer.groups.add(self.viewer_group)
        self.client = APIClient()
        self.client.defaults["HTTP_HOST"] = "localhost"

    def test_operator_can_discover_onvif_devices(self):
        self.client.force_authenticate(user=self.operator)
        expected = [{
            "id": "onvif-192.168.1.20:80",
            "name": "Camera",
            "manufacturer": "",
            "model": "",
            "host": "192.168.1.20",
            "port": 80,
            "connection_type": "ONVIF",
            "protocol": "ONVIF",
            "status": "Discovered",
        }]

        with patch("api.views.discover_onvif_cameras", return_value=expected):
            response = self.client.get("/api/cameras/discover-onvif/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["devices"], expected)

    def test_viewer_cannot_scan_local_devices(self):
        self.client.force_authenticate(user=self.viewer)

        with patch("api.views.discover_local_cameras") as discover:
            response = self.client.get("/api/cameras/discover-local/")

        self.assertEqual(response.status_code, 403)
        discover.assert_not_called()

    def test_operator_can_scan_local_network_for_camera_candidates(self):
        self.client.force_authenticate(user=self.operator)
        network_result = {
            "devices": [{
                "id": "rtsp-192.168.1.20:554",
                "name": "RTSP camera",
                "manufacturer": "",
                "model": "",
                "host": "192.168.1.20",
                "port": 554,
                "connection_type": "RTSP",
                "protocol": "RTSP",
                "status": "RTSP service found",
                "stream_url": "rtsp://192.168.1.20:554/",
            }],
            "networks_scanned": ["192.168.1.0/24"],
            "detail": "Scanned local network.",
        }

        with (
            patch("api.views.discover_onvif_cameras", return_value=[]),
            patch("api.views.discover_network_cameras", return_value=network_result),
        ):
            response = self.client.get("/api/cameras/discover-network/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["devices"], network_result["devices"])
        self.assertEqual(
            response.data["networks_scanned"],
            ["192.168.1.0/24"],
        )

    def test_local_camera_can_be_saved_without_database_migration(self):
        self.client.force_authenticate(user=self.operator)

        response = self.client.post(
            "/api/cameras/",
            {
                "name": "USB Camera",
                "connection_type": Camera.ConnectionType.LOCAL,
                "main_stream_url": "local://0",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        stream = CameraStream.objects.get(camera_id=response.data["id"])
        self.assertEqual(stream.url, "local://0")
        self.assertEqual(stream.protocol, CameraStream.Protocol.OTHER)

    def test_pre_save_connection_test_never_returns_credentials(self):
        self.client.force_authenticate(user=self.operator)
        result = {
            "status": "connected",
            "detail": "Camera stream connected successfully.",
            "fps": 25,
            "width": 640,
            "height": 480,
        }

        with patch(
            "api.views.CameraViewSet._probe_camera_stream",
            return_value=result,
        ):
            response = self.client.post(
                "/api/cameras/test-stream/",
                {
                    "stream_url": "rtsp://192.168.1.20/live",
                    "connection_type": "RTSP",
                    "username": "operator",
                    "password": "do-not-return-this",
                },
                format="json",
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], "connected")
        self.assertNotIn("password", response.data)
        self.assertNotIn("do-not-return-this", str(response.data))

    def test_operator_can_resolve_onvif_stream_uri(self):
        self.client.force_authenticate(user=self.operator)
        safe_uri = "rtsp://192.168.1.20:554/live"

        with patch(
            "api.views.discover_onvif_stream",
            return_value=safe_uri,
        ) as resolve:
            response = self.client.post(
                "/api/cameras/resolve-onvif-stream/",
                {
                    "host": "192.168.1.20",
                    "port": 80,
                    "username": "operator",
                    "password": "do-not-return-this",
                },
                format="json",
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["stream_url"], safe_uri)
        self.assertNotIn("do-not-return-this", str(response.data))
        resolve.assert_called_once()

    def test_pre_save_local_camera_test_uses_discovered_index(self):
        self.client.force_authenticate(user=self.operator)
        result = {"status": "connected", "detail": "Frame received."}

        with patch(
            "api.views.CameraViewSet._probe_camera_stream",
            return_value=result,
        ) as probe:
            response = self.client.post(
                "/api/cameras/test-stream/",
                {
                    "stream_url": "local://0",
                    "connection_type": "LOCAL",
                    "username": "",
                    "password": "",
                },
                format="json",
            )

        self.assertEqual(response.status_code, 200)
        probe.assert_called_once_with("local://0", "", "")

    def test_pre_save_test_rejects_embedded_url_credentials(self):
        self.client.force_authenticate(user=self.operator)

        with patch(
            "api.views.CameraViewSet._probe_camera_stream"
        ) as probe:
            response = self.client.post(
                "/api/cameras/test-stream/",
                {
                    "stream_url": "rtsp://operator:secret@192.168.1.20/live",
                    "connection_type": "RTSP",
                },
                format="json",
            )

        self.assertEqual(response.status_code, 400)
        self.assertNotIn("secret", str(response.data))
        probe.assert_not_called()

    def test_discovery_endpoints_require_authentication(self):
        response = self.client.get("/api/cameras/discover-onvif/")

        self.assertEqual(response.status_code, 401)
