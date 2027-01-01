from django.utils import timezone
from urllib.parse import urlsplit
from rest_framework import status, viewsets
from rest_framework.decorators import (
    action,
    api_view,
    permission_classes,
)
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken, BlacklistedToken

from .organization import organization_queryset
from .permissions import (
    IsAdminOrSuperAdmin,
    IsOperatorOrAbove,
    IsSuperAdmin,
    IsViewerOrAbove,
)
from audit.models import AuditLog
from alerts.models import Alert

from .serializers import (
    CameraSerializer,
    CameraStreamSerializer,
    DetectionSerializer,
    TrackingPointSerializer,
    TrackingLocationSerializer,
    TrackingCameraVisitSerializer,
    CurrentUserSerializer,
    PersonProfileSerializer,
    VehicleProfileSerializer,
    IdentityMatchSerializer,
    EventSerializer,
    PasswordChangeSerializer,
)


from rest_framework_simplejwt.views import TokenObtainPairView
from .serializers import LoginTokenObtainPairSerializer


class LoginTokenObtainPairView(TokenObtainPairView):
    """
    JWT login endpoint with successful-login audit logging.
    """

    serializer_class = LoginTokenObtainPairSerializer

from streaming.camera_monitor_manager import CameraMonitorManager, camera_monitor_manager

from ai_engine.camera_inference_service import (
    CameraInferenceError,
    CameraInferenceService,
)

from cameras.models import Camera, CameraStream as CameraStreamModel
from cameras import connection_discovery as camera_connection_discovery_service
from cameras.connection_discovery import (
    CameraDiscoveryError,
    discover_onvif_stream,
    find_working_rtsp_stream,
)
from streaming.camera_stream_service import (
    CameraStream,
    CameraStreamError,
    normalize_camera_source,
)

from cameras.ptz_service import (
    PTZError,
    ONVIFPTZService,
    detect_ptz,
)

from recordings.models import Recording
from events.models import (
    PersonProfile,
    VehicleProfile,
    IdentityMatch,
    Detection,
    TrackingSession,
    TrackingPoint,
    TrackingLocation,
    TrackingCameraVisit,
    Event,
)
from events.tracking_summary_service import get_tracking_session_summary
from events.analytics_service import get_tracking_analytics


def discover_onvif_cameras():
    return camera_connection_discovery_service.discover_onvif_devices()


def discover_local_cameras():
    return camera_connection_discovery_service.discover_local_cameras()


def discover_network_cameras():
    return camera_connection_discovery_service.discover_network_cameras()


@api_view(["GET"])
@permission_classes([AllowAny])
def health_check(request):
    return Response(
        {
            "status": "ok",
            "service": "AKS VisionX API",
            "version": "1.0.0",
        }
    )


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def current_user(request):
    return Response(CurrentUserSerializer(request.user).data)


@api_view(["GET"])
@permission_classes([IsViewerOrAbove])
def viewer_test(request):
    return Response(
        {
            "status": "ok",
            "permission": "viewer_or_above",
            "user": request.user.username,
        }
    )


@api_view(["GET"])
@permission_classes([IsOperatorOrAbove])
def operator_test(request):
    return Response(
        {
            "status": "ok",
            "permission": "operator_or_above",
            "user": request.user.username,
        }
    )


@api_view(["GET"])
@permission_classes([IsAdminOrSuperAdmin])
def admin_test(request):
    return Response(
        {
            "status": "ok",
            "permission": "admin_or_super_admin",
            "user": request.user.username,
        }
    )


@api_view(["GET"])
@permission_classes([IsSuperAdmin])
def super_admin_test(request):
    return Response(
        {
            "status": "ok",
            "permission": "super_admin",
            "user": request.user.username,
        }
    )


class CameraViewSet(viewsets.ModelViewSet):
    serializer_class = CameraSerializer

    def get_queryset(self):
        queryset = (
            Camera.objects
            .select_related("organization", "created_by")
            .prefetch_related("streams")
            .all()
        )

        return organization_queryset(
            queryset,
            self.request.user,
        )

    def get_permissions(self):
        if self.action in ["list", "retrieve"]:
            permission_classes = [IsViewerOrAbove]

        elif self.action in [
            "create",
            "partial_update",
            "update",
            "discover_local",
            "discover_onvif",
            "discover_network",
            "resolve_onvif_stream",
            "find_rtsp_stream",
            "test_stream",
            "process_frame",
            "test_connection",
            "start_monitoring",
            "stop_monitoring",
            "ptz_detect",
            "ptz_status",
            "ptz_move",
            "ptz_stop",
            "ptz_home",
            "ptz_presets",
            "ptz_preset",
        ]:
            permission_classes = [IsOperatorOrAbove]

        elif self.action == "destroy":
            permission_classes = [IsAdminOrSuperAdmin]

        else:
            permission_classes = [IsAuthenticated]

        return [
            permission()
            for permission in permission_classes
        ]

    @action(
        detail=False,
        methods=["get", "post"],
        url_path="discover-onvif",
    )
    def discover_onvif(self, request):
        try:
            result = discover_onvif_cameras()
        except CameraDiscoveryError as exc:
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        devices = result.get("devices", []) if isinstance(result, dict) else result
        detail = (
            result.get("detail") or result.get("message")
            if isinstance(result, dict)
            else None
        )
        return Response(
            {
                "devices": devices,
                "detail": detail or (
                    "No ONVIF cameras responded to discovery."
                    if not devices
                    else f"Found {len(devices)} ONVIF camera(s)."
                ),
            }
        )

    @action(detail=False, methods=["get", "post"], url_path="discover-network")
    def discover_network(self, request):
        onvif_error = None
        try:
            onvif_devices = discover_onvif_cameras()
        except CameraDiscoveryError as exc:
            onvif_devices = []
            onvif_error = str(exc)

        network_result = discover_network_cameras()
        devices = {
            device["id"]: device
            for device in [*onvif_devices, *network_result["devices"]]
        }
        detail = (
            f"Found {len(devices)} network camera candidate(s). "
            f"{network_result['detail']}"
        )
        if onvif_error and not network_result["networks_scanned"]:
            detail = onvif_error

        return Response(
            {
                "devices": list(devices.values()),
                "detail": detail,
                "networks_scanned": network_result["networks_scanned"],
            }
        )

    @action(
        detail=False,
        methods=["get", "post"],
        url_path="discover-local",
    )
    def discover_local(self, request):
        result = discover_local_cameras()
        devices = result.get("devices", []) if isinstance(result, dict) else result
        detail = (
            result.get("detail") or result.get("message")
            if isinstance(result, dict)
            else None
        )
        return Response(
            {
                "devices": devices,
                "detail": detail or (
                    "No local cameras returned a video frame."
                    if not devices
                    else f"Found {len(devices)} local camera(s)."
                ),
            }
        )

    @action(
        detail=False,
        methods=["post"],
        url_path="resolve-onvif-stream",
    )
    def resolve_onvif_stream(self, request):
        try:
            stream_url = discover_onvif_stream(
                request.data.get("host"),
                request.data.get("port", 80),
                request.data.get("username", ""),
                request.data.get("password", ""),
            )
        except CameraDiscoveryError as exc:
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response({"stream_url": stream_url})

    @action(
        detail=False,
        methods=["post"],
        url_path="find-rtsp-stream",
    )
    def find_rtsp_stream(self, request):
        try:
            result = find_working_rtsp_stream(
                request.data.get("host"),
                request.data.get("port", 554),
                request.data.get("username", ""),
                request.data.get("password", ""),
            )
        except CameraDiscoveryError as exc:
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(result)

    @staticmethod
    def _probe_camera_stream(stream_url, username="", password=""):
        import cv2
        from types import SimpleNamespace

        credential_source = SimpleNamespace(
            username=username,
            get_credential=lambda: password,
        )
        authenticated_url = CameraMonitorManager._build_authenticated_stream_url(
            credential_source,
            stream_url,
        )
        source = normalize_camera_source(authenticated_url)
        if isinstance(source, int):
            backend = cv2.CAP_DSHOW if hasattr(cv2, "CAP_DSHOW") else cv2.CAP_ANY
            capture = cv2.VideoCapture(source, backend)
        else:
            capture = cv2.VideoCapture(source)

        try:
            if not isinstance(source, int):
                capture.set(cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, 5000)
                capture.set(cv2.CAP_PROP_READ_TIMEOUT_MSEC, 5000)
            opened = capture.isOpened()
            ok, frame = capture.read() if opened else (False, None)
            fps = capture.get(cv2.CAP_PROP_FPS) if opened else 0
            width = capture.get(cv2.CAP_PROP_FRAME_WIDTH) if opened else 0
            height = capture.get(cv2.CAP_PROP_FRAME_HEIGHT) if opened else 0
        except cv2.error:
            return {
                "status": "failed",
                "detail": "Camera connection test failed. Check the URL, network, and credentials.",
            }
        finally:
            capture.release()

        if not opened:
            return {
                "status": "failed",
                "detail": "Camera stream could not be opened. Check the URL, network, and credentials.",
            }
        if not ok or frame is None:
            return {
                "status": "timeout",
                "detail": "Connected to the stream but no frame was received.",
            }

        return {
            "status": "connected",
            "detail": "Camera stream connected successfully.",
            "fps": round(float(fps or 0), 2),
            "width": int(width or 0),
            "height": int(height or 0),
        }

    @action(
        detail=False,
        methods=["post"],
        url_path="test-stream",
    )
    def test_stream(self, request):
        stream_url = str(request.data.get("stream_url") or "").strip()
        if not stream_url:
            return Response(
                {"detail": "A stream URL or discovered local camera is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        parsed_stream_url = urlsplit(stream_url)
        if parsed_stream_url.username or parsed_stream_url.password:
            return Response(
                {
                    "detail": (
                        "Keep camera credentials in the username and password fields, "
                        "not in the stream URL."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not stream_url.lower().startswith(
            ("rtsp://", "rtsps://", "http://", "https://", "local://")
        ):
            return Response(
                {"detail": "Enter a supported camera stream URL."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if stream_url.lower().startswith("local://") and request.data.get("connection_type") != Camera.ConnectionType.LOCAL:
            return Response(
                {"detail": "Select Local for a local camera source."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            result = self._probe_camera_stream(
                stream_url,
                str(request.data.get("username") or ""),
                str(request.data.get("password") or ""),
            )
        except ValueError as exc:
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(result)

    def destroy(self, request, *args, **kwargs):
        camera = self.get_object()

        if camera.recordings.exists() or camera.events.exists():
            camera_monitor_manager.stop_camera(camera.id)
            camera.enabled = False
            camera.status = Camera.Status.OFFLINE
            camera.save(
                update_fields=[
                    "enabled",
                    "status",
                    "updated_at",
                ]
            )

            return Response(
                {
                    "status": "disabled",
                    "detail": (
                        "Camera has recordings or events, so it "
                        "was disabled instead of deleted."
                    ),
                    "camera_id": camera.id,
                },
                status=status.HTTP_200_OK,
            )

        camera_monitor_manager.stop_camera(camera.id)
        return super().destroy(request, *args, **kwargs)

    @action(
        detail=True,
        methods=["post"],
        url_path="test-connection",
    )
    def test_connection(self, request, pk=None):
        if pk is None:
            try:
                result = camera_connection_discovery_service.test(
                    camera_type=request.data.get("camera_type"),
                    host=request.data.get("host"),
                    port=request.data.get("port"),
                    username=request.data.get("username", ""),
                    password=request.data.get("password", ""),
                    stream_url=request.data.get("stream_url", ""),
                )
            except CameraDiscoveryError as exc:
                return Response(
                    {
                        "success": False,
                        "reachable": False,
                        "message": str(exc),
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            return Response(result)

        camera = self.get_object()

        stream_url = request.data.get("stream_url")

        main_stream = (
            camera.streams
            .filter(
                stream_type=CameraStreamModel.StreamType.MAIN,
                enabled=True,
            )
            .first()
        )

        if not stream_url and main_stream is not None:
            stream_url = main_stream.url

        stream_url = str(stream_url or "").strip()

        if not stream_url:
            return Response(
                {
                    "status": "invalid_url",
                    "detail": "A stream URL is required.",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not stream_url.lower().startswith(
            ("rtsp://", "rtsps://", "http://", "https://", "local://")
        ):
            return Response(
                {
                    "status": "invalid_url",
                    "detail": (
                        "Stream URL must use rtsp://, rtsps://, "
                        "http://, https://, or a discovered local:// index."
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            if stream_url.lower().startswith("local://"):
                stream = CameraStream(
                    source=stream_url,
                    reconnect_attempts=1,
                    reconnect_delay=0,
                )
                try:
                    stream.connect()
                    stream.read()
                    properties = stream.get_properties()
                finally:
                    stream.release()
                return Response(
                    {
                        "status": "connected",
                        "detail": "Camera stream connected successfully.",
                        "fps": properties.get("fps", 0),
                        "width": properties.get("width", 0),
                        "height": properties.get("height", 0),
                    },
                    status=status.HTTP_200_OK,
                )

            result = self._probe_camera_stream(
                stream_url,
                camera.username,
                camera.get_credential(),
            )
            if result["status"] != "connected":
                return Response(result, status=status.HTTP_200_OK)

            fps = result["fps"]
            width = result["width"]
            height = result["height"]

            if main_stream is not None:
                update_fields = ["updated_at"]

                if width:
                    main_stream.width = int(width)
                    update_fields.append("width")

                if height:
                    main_stream.height = int(height)
                    update_fields.append("height")

                if fps:
                    main_stream.fps = round(float(fps), 2)
                    update_fields.append("fps")

                main_stream.save(update_fields=update_fields)

            return Response(
                {
                    "status": "connected",
                    "detail": "Camera stream connected successfully.",
                    "fps": fps,
                    "width": width,
                    "height": height,
                },
                status=status.HTTP_200_OK,
            )

        except Exception as exc:
            message = str(exc).lower()
            connection_status = (
                "authentication_failed"
                if "auth" in message or "401" in message
                else "failed"
            )

            return Response(
                {
                    "status": connection_status,
                    "detail": (
                        "Camera connection test failed. "
                        "Check URL, network, and credentials."
                    ),
                },
                status=status.HTTP_200_OK,
            )

    @action(
        detail=True,
        methods=["post"],
        url_path="start",
    )
    def start_monitoring(self, request, pk=None):
        camera = self.get_object()

        if not camera.enabled:
            return Response(
                {"detail": "Camera is disabled."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        started = camera_monitor_manager.start_camera(camera.id)

        return Response(
            {
                "status": (
                    "started"
                    if started
                    else "already_running"
                ),
                "camera_id": camera.id,
                "running": camera_monitor_manager.is_running(
                    camera.id
                ),
            }
        )

    @action(
        detail=True,
        methods=["post"],
        url_path="stop",
    )
    def stop_monitoring(self, request, pk=None):
        camera = self.get_object()

        stopped = camera_monitor_manager.stop_camera(
            camera.id
        )

        return Response(
            {
                "status": (
                    "stopping"
                    if stopped
                    else "not_running"
                ),
                "camera_id": camera.id,
                "running": camera_monitor_manager.is_running(
                    camera.id
                ),
            }
        )


    @action(
        detail=True,
        methods=["post"],
        url_path="ptz/detect",
    )
    def ptz_detect(self, request, pk=None):
        camera = self.get_object()

        result = detect_ptz(camera)

        return Response(result)

    @action(
        detail=True,
        methods=["get"],
        url_path="ptz/status",
    )
    def ptz_status(self, request, pk=None):
        camera = self.get_object()

        if not camera.ptz_supported:
            return Response(
                {
                    "camera_id": camera.id,
                    "supported": False,
                    "onvif_supported": camera.onvif_supported,
                    "ptz_supported": camera.ptz_supported,
                }
            )

        try:
            service = ONVIFPTZService(camera)
            data = service.get_status()

            return Response(
                {
                    **data,
                    "onvif_supported": True,
                    "ptz_supported": True,
                }
            )

        except PTZError as exc:
            return Response(
                {
                    "camera_id": camera.id,
                    "supported": False,
                    "onvif_supported": camera.onvif_supported,
                    "ptz_supported": False,
                    "detail": str(exc),
                },
                status=status.HTTP_200_OK,
            )

    @action(
        detail=True,
        methods=["post"],
        url_path="ptz/move",
    )
    def ptz_move(self, request, pk=None):
        camera = self.get_object()

        if not camera.ptz_supported:
            return Response(
                {
                    "detail": "Physical PTZ is not supported by this camera."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            pan = float(request.data.get("pan", 0))
            tilt = float(request.data.get("tilt", 0))
            zoom = float(request.data.get("zoom", 0))
            timeout = float(
                request.data.get(
                    "timeout",
                    0.8,
                )
            )

            pan = max(-1.0, min(1.0, pan))
            tilt = max(-1.0, min(1.0, tilt))
            zoom = max(-1.0, min(1.0, zoom))

            service = ONVIFPTZService(camera)

            result = service.continuous_move(
                pan=pan,
                tilt=tilt,
                zoom=zoom,
                timeout_seconds=timeout,
            )

            return Response(result)

        except PTZError as exc:
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        except (TypeError, ValueError):
            return Response(
                {"detail": "Invalid PTZ values."},
                status=status.HTTP_400_BAD_REQUEST,
            )

    @action(
        detail=True,
        methods=["post"],
        url_path="ptz/stop",
    )
    def ptz_stop(self, request, pk=None):
        camera = self.get_object()

        if not camera.ptz_supported:
            return Response(
                {
                    "detail": "Physical PTZ is not supported."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            service = ONVIFPTZService(camera)
            return Response(service.stop())

        except PTZError as exc:
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )

    @action(
        detail=True,
        methods=["post"],
        url_path="ptz/home",
    )
    def ptz_home(self, request, pk=None):
        camera = self.get_object()

        if not camera.ptz_supported:
            return Response(
                {
                    "detail": "Physical PTZ is not supported."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            service = ONVIFPTZService(camera)
            return Response(
                service.goto_home()
            )

        except PTZError as exc:
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )

    @action(
        detail=True,
        methods=["get"],
        url_path="ptz/presets",
    )
    def ptz_presets(self, request, pk=None):
        camera = self.get_object()

        if not camera.ptz_supported:
            return Response(
                {
                    "supported": False,
                    "presets": [],
                }
            )

        try:
            service = ONVIFPTZService(camera)

            return Response(
                {
                    "supported": True,
                    "presets": service.get_presets(),
                }
            )

        except PTZError as exc:
            return Response(
                {
                    "supported": False,
                    "presets": [],
                    "detail": str(exc),
                }
            )

    @action(
        detail=True,
        methods=["post"],
        url_path="ptz/preset",
    )
    def ptz_preset(self, request, pk=None):
        camera = self.get_object()

        if not camera.ptz_supported:
            return Response(
                {
                    "detail": "Physical PTZ is not supported."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        token = str(
            request.data.get(
                "token",
                "",
            )
        ).strip()

        if not token:
            return Response(
                {"detail": "Preset token is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            service = ONVIFPTZService(camera)

            return Response(
                service.goto_preset(token)
            )

        except PTZError as exc:
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )


    @action(
        detail=False,
        methods=["get"],
        url_path="health",
    )
    def health(self, request):
        cameras = list(
            self.get_queryset()
            .order_by("id")
        )

        active_recordings = {
            recording.camera_id: recording
            for recording in (
                Recording.objects
                .filter(
                    camera__in=cameras,
                    status=Recording.Status.RECORDING,
                )
                .order_by(
                    "camera_id",
                    "-started_at",
                    "-id",
                )
            )
        }

        result = []

        for camera in cameras:
            monitor = (
                camera_monitor_manager
                .get_status(camera.id)
            )

            ai = (
                camera_monitor_manager
                .get_ai_status(camera.id)
            )

            recording = active_recordings.get(
                camera.id
            )

            result.append(
                {
                    "camera_id": camera.id,
                    "name": camera.name,
                    "enabled": camera.enabled,

                    "status": camera.status,
                    "running": monitor.get(
                        "running",
                        False,
                    ),

                    "connection_state": monitor.get(
                        "connection_state",
                        "STOPPED",
                    ),

                    "stream_healthy": monitor.get(
                        "stream_healthy",
                        False,
                    ),

                    "last_seen": camera.last_seen,
                    "last_frame_at": monitor.get(
                        "last_frame_at"
                    ),
                    "last_frame_age_ms": monitor.get(
                        "last_frame_age_ms"
                    ),

                    "consecutive_failures": monitor.get(
                        "consecutive_failures",
                        0,
                    ),

                    "recording": {
                        "active": recording is not None,
                        "id": (
                            recording.id
                            if recording is not None
                            else None
                        ),
                        "started_at": (
                            recording.started_at
                            if recording is not None
                            else None
                        ),
                    },

                    "ai": {
                        "enabled": bool(
                            camera.ai_supported
                        ),
                        "healthy": bool(
                            ai.get(
                                "overlay_available",
                                False,
                            )
                        ),
                        "persons": int(
                            ai.get(
                                "person_count",
                                0,
                            )
                            or 0
                        ),
                        "vehicles": int(
                            ai.get(
                                "vehicle_count",
                                0,
                            )
                            or 0
                        ),
                        "objects": int(
                            ai.get(
                                "object_count",
                                0,
                            )
                            or 0
                        ),
                        "updated_at": ai.get(
                            "updated_at"
                        ),
                        "overlay_available": bool(
                            ai.get(
                                "overlay_available",
                                False,
                            )
                        ),
                    },

                    "ptz": {
                        "supported": bool(
                            camera.ptz_supported
                        ),
                        "onvif_supported": bool(
                            camera.onvif_supported
                        ),
                    },

                    "stream": {
                        "width": (
                            camera.streams
                            .filter(
                                stream_type=(
                                    CameraStream
                                    .StreamType
                                    .MAIN
                                ),
                                enabled=True,
                            )
                            .values_list(
                                "width",
                                flat=True,
                            )
                            .first()
                        ),
                        "height": (
                            camera.streams
                            .filter(
                                stream_type=(
                                    CameraStream
                                    .StreamType
                                    .MAIN
                                ),
                                enabled=True,
                            )
                            .values_list(
                                "height",
                                flat=True,
                            )
                            .first()
                        ),
                        "fps": (
                            camera.streams
                            .filter(
                                stream_type=(
                                    CameraStream
                                    .StreamType
                                    .MAIN
                                ),
                                enabled=True,
                            )
                            .values_list(
                                "fps",
                                flat=True,
                            )
                            .first()
                        ),
                    },
                }
            )

        return Response(
            {
                "generated_at": timezone.now(),
                "cameras": result,
            }
        )

    @action(
        detail=True,
        methods=["get"],
        url_path="status",
    )
    def monitoring_status(self, request, pk=None):
        camera = self.get_object()

        monitor_status = camera_monitor_manager.get_status(
            camera.id
        )

        ai_status = camera_monitor_manager.get_ai_status(
            camera.id
        )

        anpr_status = camera_monitor_manager.get_anpr_status(
            camera.id
        )

        camera.refresh_from_db()

        active_recording = (
            Recording.objects
            .filter(
                camera=camera,
                status=Recording.Status.RECORDING,
            )
            .order_by("-started_at", "-id")
            .first()
        )

        main_stream = (
            camera.streams
            .filter(
                stream_type=CameraStreamModel.StreamType.MAIN,
                enabled=True,
            )
            .first()
        )

        return Response(
            {
                "camera_id": camera.id,
                "name": camera.name,
                "running": monitor_status["running"],
                "status": camera.status,
                "last_seen": camera.last_seen,
                "enabled": camera.enabled,
                "recording": active_recording is not None,
                "recording_id": (
                    active_recording.id
                    if active_recording is not None
                    else None
                ),
                "recording_started_at": (
                    active_recording.started_at
                    if active_recording is not None
                    else None
                ),
                "ai_supported": camera.ai_supported,
                "recording_enabled": camera.recording_enabled,
                "fps": (
                    main_stream.fps
                    if main_stream is not None
                    else None
                ),
                "width": (
                    main_stream.width
                    if main_stream is not None
                    else None
                ),
                "height": (
                    main_stream.height
                    if main_stream is not None
                    else None
                ),
                "ai_person_count": ai_status[
                    "person_count"
                ],
                "ai_vehicle_count": ai_status[
                    "vehicle_count"
                ],
                "ai_object_count": ai_status[
                    "object_count"
                ],
                "ai_updated_at": ai_status[
                    "updated_at"
                ],
                "ai_overlay_available": ai_status[
                    "overlay_available"
                ],
                "ai_error": ai_status.get("error"),
                "anpr_status": anpr_status["status"],
                "anpr_candidate_count": anpr_status[
                    "candidate_count"
                ],
                "anpr_updated_at": anpr_status["updated_at"],
                "anpr_error": anpr_status.get("error"),
            }
        )

    @action(
        detail=True,
        methods=["post"],
        url_path="process-frame",
    )
    def process_frame(self, request, pk=None):
        """
        Process one frame from the camera through the
        camera streaming and AI inference pipeline.
        """

        camera = self.get_object()

        # ----------------------------------------------------
        # Camera state validation
        # ----------------------------------------------------

        if not camera.enabled:
            return Response(
                {
                    "detail": "Camera is disabled.",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not camera.ai_supported:
            return Response(
                {
                    "detail": (
                        "AI processing is not supported "
                        "for this camera."
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # ----------------------------------------------------
        # Main stream validation
        # ----------------------------------------------------

        main_stream = (
            camera.streams
            .filter(
                stream_type=CameraStreamModel.StreamType.MAIN,
                enabled=True,
            )
            .first()
        )

        if main_stream is None:
            return Response(
                {
                    "detail": (
                        "No enabled main camera "
                        "stream is available."
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # ----------------------------------------------------
        # Optional request data
        # ----------------------------------------------------

        zone = request.data.get(
            "zone",
            "",
        )

        # ----------------------------------------------------
        # Camera AI service
        # ----------------------------------------------------

        stream_url = CameraMonitorManager._build_authenticated_stream_url(
            camera,
            main_stream.url,
        )

        service = CameraInferenceService(
            source=stream_url,
        )

        try:
            service.connect()

            result = service.process_frame(
                camera=camera,
                zone=zone,
            )

            ended_tracking_sessions = (
                service.cleanup_stale_tracking()
            )

        except CameraInferenceError as exc:
            return Response(
                {
                    "detail": str(exc),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # ----------------------------------------------------
        # Response
        # ----------------------------------------------------

        detections = result.get(
            "detections",
            [],
        )

        sessions = result.get(
            "sessions",
            [],
        )

        return Response(
            {
                "status": "processed",
                "camera_id": camera.id,
                "zone": zone,
                "detection_count": len(detections),
                "session_count": len(sessions),
                "ended_tracking_sessions": (
                    ended_tracking_sessions
                ),
            },
            status=status.HTTP_200_OK,
        )


class CameraStreamViewSet(viewsets.ModelViewSet):
    serializer_class = CameraStreamSerializer

    def get_queryset(self):
        queryset = (
            CameraStreamModel.objects
            .select_related("camera", "camera__organization")
            .all()
        )

        if self.request.user.groups.filter(
            name="Super Admin"
        ).exists():
            return queryset

        return queryset.filter(
            camera__organization_id=self.request.user.organization_id
        )

    def get_permissions(self):
        if self.action in ["list", "retrieve"]:
            permission_classes = [IsViewerOrAbove]
        elif self.action in ["create", "partial_update", "update"]:
            permission_classes = [IsOperatorOrAbove]
        elif self.action == "destroy":
            permission_classes = [IsAdminOrSuperAdmin]
        else:
            permission_classes = [IsAuthenticated]

        return [permission() for permission in permission_classes]


class PersonProfileViewSet(viewsets.ModelViewSet):
    serializer_class = PersonProfileSerializer

    def get_queryset(self):
        queryset = (
            PersonProfile.objects
            .select_related("organization")
            .all()
        )

        return organization_queryset(
            queryset,
            self.request.user,
        )

    def get_permissions(self):
        if self.action in ["list", "retrieve"]:
            permission_classes = [IsViewerOrAbove]
        elif self.action in ["create", "partial_update", "update"]:
            permission_classes = [IsOperatorOrAbove]
        elif self.action == "destroy":
            permission_classes = [IsAdminOrSuperAdmin]
        else:
            permission_classes = [IsAuthenticated]

        return [permission() for permission in permission_classes]

    def perform_create(self, serializer):
        serializer.save(
            organization=self.request.user.organization,
        )

class VehicleProfileViewSet(viewsets.ModelViewSet):
    serializer_class = VehicleProfileSerializer

    def get_queryset(self):
        queryset = (
            VehicleProfile.objects
            .select_related("organization")
            .all()
        )

        return organization_queryset(
            queryset,
            self.request.user,
        )

    def get_permissions(self):
        if self.action in ["list", "retrieve"]:
            permission_classes = [IsViewerOrAbove]
        elif self.action in ["create", "partial_update", "update"]:
            permission_classes = [IsOperatorOrAbove]
        elif self.action == "destroy":
            permission_classes = [IsAdminOrSuperAdmin]
        else:
            permission_classes = [IsAuthenticated]

        return [permission() for permission in permission_classes]

    def perform_create(self, serializer):
        serializer.save(
            organization=self.request.user.organization,
        )

class IdentityMatchViewSet(viewsets.ModelViewSet):
    serializer_class = IdentityMatchSerializer

    def get_queryset(self):
        queryset = (
            IdentityMatch.objects
            .select_related(
                "organization",
                "tracking_session",
                "person_profile",
                "vehicle_profile",
            )
            .all()
        )

        return organization_queryset(
            queryset,
            self.request.user,
        )

    def get_permissions(self):
        if self.action in ["list", "retrieve"]:
            permission_classes = [IsViewerOrAbove]
        elif self.action in ["create", "partial_update", "update"]:
            permission_classes = [IsOperatorOrAbove]
        elif self.action == "destroy":
            permission_classes = [IsAdminOrSuperAdmin]
        else:
            permission_classes = [IsAuthenticated]

        return [permission() for permission in permission_classes]

    def perform_create(self, serializer):
        tracking_session = serializer.validated_data[
            "tracking_session"
        ]

        serializer.save(
            organization=tracking_session.organization,
        )

@api_view(["GET"])
@permission_classes([IsViewerOrAbove])
def tracking_session_summary(request, tracking_id):
    """
    Return the latest tracking session history for a tracking identity.

    A tracking_id can have multiple sessions because a new session is
    created after a previous session has ended.

    Normal users can only access sessions belonging to their organization.
    Super Admin can access sessions across organizations.
    """

    queryset = TrackingSession.objects.select_related(
        "organization",
        "camera",
        "person_profile",
        "vehicle_profile",
    )

    if not request.user.groups.filter(
        name="Super Admin"
    ).exists():
        queryset = queryset.filter(
            organization_id=request.user.organization_id,
        )

    session = (
        queryset
        .filter(tracking_id=tracking_id)
        .order_by("-created_at", "-id")
        .first()
    )

    if session is None:
        from django.http import Http404
        raise Http404

    return Response(
        get_tracking_session_summary(session)
    )


@api_view(["GET"])
@permission_classes([IsViewerOrAbove])
def tracking_analytics(request):
    period = request.query_params.get("period", "daily")
    try:
        result = get_tracking_analytics(
            organization_queryset(TrackingSession.objects.all(), request.user),
            organization_queryset(Detection.objects.all(), request.user),
            period=period,
        )
    except ValueError as exc:
        return Response(
            {"detail": str(exc)},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return Response(result)


class EventViewSet(viewsets.ModelViewSet):
    serializer_class = EventSerializer

    def get_queryset(self):
        queryset = (
            Event.objects
            .select_related(
                "organization",
                "camera",
                "recording",
            )
            .all()
        )

        # Organization isolation first
        queryset = organization_queryset(
            queryset,
            self.request.user,
        )

        params = self.request.query_params

        # Filter by event type
        event_type = params.get("event_type")
        if event_type:
            queryset = queryset.filter(
                event_type=event_type.upper()
            )

        # Filter by event status
        event_status = params.get("status")
        if event_status:
            queryset = queryset.filter(
                status=event_status.upper()
            )

        # Filter by camera
        camera = params.get("camera")
        if camera:
            try:
                queryset = queryset.filter(
                    camera_id=int(camera)
                )
            except (TypeError, ValueError):
                queryset = queryset.none()

        return queryset

    def get_permissions(self):
        if self.action in ["list", "retrieve"]:
            permission_classes = [IsViewerOrAbove]

        elif self.action in [
            "create",
            "partial_update",
            "update",
        ]:
            permission_classes = [IsOperatorOrAbove]

        elif self.action == "destroy":
            permission_classes = [IsAdminOrSuperAdmin]

        else:
            permission_classes = [IsAuthenticated]

        return [
            permission()
            for permission in permission_classes
        ]

    def perform_create(self, serializer):
        camera = serializer.validated_data["camera"]

        serializer.save(
            organization=camera.organization,
        )
    
@api_view(["GET"])
@permission_classes([IsViewerOrAbove])
def dashboard_summary(request):
    """
    Lightweight dashboard summary endpoint.
    """

    camera_qs = organization_queryset(
        Camera.objects.all(),
        request.user,
    )

    detection_qs = organization_queryset(
        Detection.objects.all(),
        request.user,
    )

    person_qs = organization_queryset(
        PersonProfile.objects.all(),
        request.user,
    )

    vehicle_qs = organization_queryset(
        VehicleProfile.objects.all(),
        request.user,
    )

    event_qs = organization_queryset(
        Event.objects.all(),
        request.user,
    )

    alert_qs = organization_queryset(
        Alert.objects.all(),
        request.user,
    )

    tracking_session_qs = organization_queryset(
        TrackingSession.objects.all(),
        request.user,
    )

    tracking_point_qs = TrackingPoint.objects.filter(
        tracking_session__in=tracking_session_qs,
    )

    tracking_location_qs = TrackingLocation.objects.filter(
        tracking_session__in=tracking_session_qs,
    )

    tracking_visit_qs = TrackingCameraVisit.objects.filter(
        tracking_session__in=tracking_session_qs,
    )

    recording_qs = organization_queryset(
        Recording.objects.all(),
        request.user,
        field="camera__organization",
    )

    cameras = []

    for camera in camera_qs.order_by("id"):
        active_recording = (
            recording_qs
            .filter(
                camera=camera,
                status=Recording.Status.RECORDING,
            )
            .order_by("-started_at", "-id")
            .first()
        )

        cameras.append(
            {
                "id": camera.id,
                "name": camera.name,
                "status": camera.status,
                "running": camera_monitor_manager.is_running(
                    camera.id
                ),
                "recording": (
                    active_recording is not None
                ),
                "last_seen": camera.last_seen,
            }
        )

    recent_events = list(
        event_qs
        .order_by("-occurred_at", "-id")
        .values(
            "id",
            "camera_id",
            "event_type",
            "status",
            "title",
            "description",
            "occurred_at",
            "confidence",
        )[:5]
    )

    recent_alerts = list(
        alert_qs
        .order_by("-created_at", "-id")
        .values(
            "id",
            "camera_id",
            "event_id",
            "source",
            "severity",
            "status",
            "title",
            "message",
            "created_at",
        )[:5]
    )

    recent_detections = list(
        detection_qs
        .order_by("-last_seen_at", "-id")
        .values(
            "id",
            "camera_id",
            "event_id",
            "object_type",
            "label",
            "confidence",
            "tracking_id",
            "status",
            "first_seen_at",
            "last_seen_at",
        )[:8]
    )

    active_alerts = alert_qs.filter(
        status__in=[
            Alert.Status.NEW,
            Alert.Status.ACKNOWLEDGED,
        ]
    ).count()

    active_tracking = tracking_visit_qs.filter(
        exited_at__isnull=True,
    ).count()

    return Response(
        {
            "cameras": cameras,
            "counts": {
                "cameras": camera_qs.count(),
                "online_cameras": camera_qs.filter(
                    status=Camera.Status.ONLINE
                ).count(),
                "running_cameras": sum(
                    1
                    for camera in cameras
                    if camera["running"]
                ),
                "recording_cameras": sum(
                    1
                    for camera in cameras
                    if camera["recording"]
                ),
                "detections": detection_qs.count(),
                "persons": person_qs.count(),
                "vehicles": vehicle_qs.count(),
                "events": event_qs.count(),
                "alerts": alert_qs.count(),
                "active_alerts": active_alerts,
                "tracking_sessions": tracking_session_qs.count(),
                "tracking_points": tracking_point_qs.count(),
                "tracking_locations": tracking_location_qs.count(),
                "camera_visits": tracking_visit_qs.count(),
                "active_tracking": active_tracking,
                "recordings": recording_qs.count(),
            },
            "recent_events": recent_events,
            "recent_alerts": recent_alerts,
            "recent_detections": recent_detections,
        }
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])



def change_password(request):
    """
    Change the authenticated user's password.

    Existing refresh tokens are blacklisted after a successful password
    change so previously issued sessions cannot obtain new access tokens.
    """
    serializer = PasswordChangeSerializer(
        data=request.data,
        context={"request": request},
    )

    if not serializer.is_valid():
        return Response(
            serializer.errors,
            status=status.HTTP_400_BAD_REQUEST,
        )

    user = request.user
    user.set_password(serializer.validated_data["new_password"])
    user.save(update_fields=["password"])

    blacklisted = 0

    outstanding_tokens = OutstandingToken._default_manager.filter(
        user=user
    )

    for outstanding in outstanding_tokens:
        try:
            BlacklistedToken._default_manager.get_or_create(
                token=outstanding
            )
            blacklisted += 1
        except Exception:
            continue

    AuditLog.objects.create(
        organization=user.organization,
        user=user,
        action=AuditLog.Action.PASSWORD_CHANGED,
        result=AuditLog.Result.SUCCESS,
        description="User password changed successfully.",
        ip_address=request.META.get("REMOTE_ADDR"),
        user_agent=request.META.get("HTTP_USER_AGENT", ""),
        metadata={
            "tokens_blacklisted": blacklisted,
        },
    )

    return Response(
        {
            "detail": "Password changed successfully.",
            "refresh_tokens_blacklisted": blacklisted,
        },
        status=status.HTTP_200_OK,
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def logout(request):
    """
    Blacklist the supplied refresh token and record the logout event.
    """
    refresh_token = request.data.get("refresh")

    if not refresh_token:
        return Response(
            {"detail": "Refresh token is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        token = RefreshToken(refresh_token)
        token.blacklist()
    except Exception:
        return Response(
            {"detail": "Invalid or already blacklisted refresh token."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    user = request.user

    AuditLog.objects.create(
        organization=user.organization,
        user=user,
        action=AuditLog.Action.LOGOUT,
        result=AuditLog.Result.SUCCESS,
        description="User logged out successfully.",
        ip_address=request.META.get("REMOTE_ADDR"),
        user_agent=request.META.get("HTTP_USER_AGENT", ""),
        metadata={
            "refresh_token_blacklisted": True,
        },
    )

    return Response(
        {"detail": "Logout successful."},
        status=status.HTTP_200_OK,
    )


class DetectionViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = DetectionSerializer

    def get_queryset(self):
        queryset = (
            Detection.objects
            .select_related(
                "organization",
                "camera",
                "event",
            )
            .all()
        )

        return organization_queryset(
            queryset,
            self.request.user,
        )

    def get_permissions(self):
        return [IsViewerOrAbove()]


class TrackingPointViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = TrackingPointSerializer

    def get_queryset(self):
        queryset = (
            TrackingPoint.objects
            .select_related(
                "tracking_session",
                "camera",
                "tracking_session__organization",
            )
            .all()
        )

        if self.request.user.groups.filter(
            name="Super Admin"
        ).exists():
            return queryset

        return queryset.filter(
            tracking_session__organization_id=(
                self.request.user.organization_id
            )
        )

    def get_permissions(self):
        return [IsViewerOrAbove()]


class TrackingLocationViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = TrackingLocationSerializer

    def get_queryset(self):
        queryset = (
            TrackingLocation.objects
            .select_related(
                "tracking_session",
                "camera",
                "tracking_session__organization",
            )
            .all()
        )

        if self.request.user.groups.filter(
            name="Super Admin"
        ).exists():
            return queryset

        return queryset.filter(
            tracking_session__organization_id=(
                self.request.user.organization_id
            )
        )

    def get_permissions(self):
        return [IsViewerOrAbove()]


class TrackingCameraVisitViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = TrackingCameraVisitSerializer

    def get_queryset(self):
        queryset = (
            TrackingCameraVisit.objects
            .select_related(
                "tracking_session",
                "camera",
                "tracking_session__organization",
            )
            .all()
        )

        if self.request.user.groups.filter(
            name="Super Admin"
        ).exists():
            return queryset

        return queryset.filter(
            tracking_session__organization_id=(
                self.request.user.organization_id
            )
        )

    def get_permissions(self):
        return [IsViewerOrAbove()]
