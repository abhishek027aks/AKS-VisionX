import ipaddress
import logging
import re
import socket
import time
import uuid
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import unquote, urlsplit, urlunsplit


logger = logging.getLogger(__name__)

ONVIF_MULTICAST_ADDRESS = ("239.255.255.250", 3702)
ONVIF_PROBE_TIMEOUT_SECONDS = 2.0
MAX_ONVIF_DEVICES = 32
MAX_LOCAL_CAMERAS = 10
MAX_NETWORKS_TO_SCAN = 4
MAX_ADDRESSES_PER_NETWORK = 254
NETWORK_SCAN_WORKERS = 32
NETWORK_SCAN_TIMEOUT_SECONDS = 0.35
RTSP_PORTS = (554, 8554, 10554)
RTSP_CONNECT_TIMEOUT_SECONDS = 0.4
RTSP_OPEN_TIMEOUT_MILLISECONDS = 900
RTSP_READ_TIMEOUT_MILLISECONDS = 900
COMMON_RTSP_PATHS = (
    "/Streaming/Channels/101",
    "/cam/realmonitor?channel=1&subtype=0",
    "/h264/ch1/main/av_stream",
    "/axis-media/media.amp",
    "/live/ch00_0",
    "/live.sdp",
    "/stream1",
    "/videoMain",
)


class CameraDiscoveryError(Exception):
    """Raised when a camera discovery or ONVIF request cannot complete."""


def _local_camera_source(index):
    return f"local://{index}"


def discover_local_cameras(max_devices=MAX_LOCAL_CAMERAS):
    import cv2

    max_devices = max(0, min(int(max_devices), MAX_LOCAL_CAMERAS))
    backend = cv2.CAP_DSHOW if hasattr(cv2, "CAP_DSHOW") else cv2.CAP_ANY
    discovered = []

    for index in range(max_devices):
        capture = None

        try:
            capture = cv2.VideoCapture(index, backend)

            if not capture.isOpened():
                continue

            ok, frame = capture.read()
            if not ok or frame is None:
                logger.info("Local camera index %s opened but returned no frame.", index)
                continue

            height, width = frame.shape[:2]
            discovered.append(
                {
                    "id": f"local-{index}",
                    "name": f"Local camera {index}",
                    "manufacturer": "",
                    "model": "",
                    "host": "",
                    "port": None,
                    "connection_type": "LOCAL",
                    "protocol": "Local",
                    "status": "Available",
                    "stream_url": _local_camera_source(index),
                    "width": int(width),
                    "height": int(height),
                }
            )
        except (cv2.error, OSError, AttributeError):
            logger.exception("Unable to inspect local camera index %s.", index)
        finally:
            if capture is not None:
                capture.release()

    return discovered


def _onvif_probe_message():
    message_id = f"uuid:{uuid.uuid4()}"
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope"
 xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing"
 xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery"
 xmlns:dn="http://www.onvif.org/ver10/network/wsdl">
 <e:Header>
  <w:MessageID>{message_id}</w:MessageID>
  <w:To>urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To>
  <w:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action>
 </e:Header>
 <e:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></e:Body>
</e:Envelope>""".encode("utf-8")


def _xml_text(element, local_name):
    for child in element.iter():
        if child.tag.rsplit("}", 1)[-1] == local_name and child.text:
            return child.text.strip()
    return ""


def _camera_scope_values(scopes):
    values = {}
    for scope in scopes.split():
        parts = urlsplit(scope)
        path = unquote(parts.path).strip("/").split("/")
        if len(path) >= 2 and path[0].lower() == "name":
            values["name"] = unquote("/".join(path[1:]))
        elif len(path) >= 2 and path[0].lower() in {"hardware", "model"}:
            values["model"] = unquote("/".join(path[1:]))
        elif len(path) >= 2 and path[0].lower() in {"manufacturer", "vendor"}:
            values["manufacturer"] = unquote("/".join(path[1:]))
    return values


def _parse_probe_response(payload):
    try:
        root = ET.fromstring(payload)
    except ET.ParseError:
        logger.info("Ignoring malformed ONVIF discovery response.")
        return None

    xaddrs = _xml_text(root, "XAddrs").split()
    scopes = _xml_text(root, "Scopes")

    for xaddr in xaddrs:
        parsed = urlsplit(xaddr)
        if parsed.scheme.lower() not in {"http", "https"} or not parsed.hostname:
            continue
        if parsed.username or parsed.password:
            continue

        try:
            port = parsed.port or (443 if parsed.scheme.lower() == "https" else 80)
        except ValueError:
            continue

        scope_values = _camera_scope_values(scopes)
        host = parsed.hostname
        display_name = scope_values.get("name") or f"ONVIF camera ({host})"
        return {
            "id": f"onvif-{host}:{port}",
            "name": display_name,
            "manufacturer": scope_values.get("manufacturer", ""),
            "model": scope_values.get("model", ""),
            "host": host,
            "port": port,
            "connection_type": "ONVIF",
            "protocol": "ONVIF",
            "status": "Discovered",
        }

    return None


def discover_onvif_cameras(timeout=ONVIF_PROBE_TIMEOUT_SECONDS):
    timeout = max(0.25, min(float(timeout), 5.0))
    probe = _onvif_probe_message()
    devices = {}

    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP) as discovery_socket:
            discovery_socket.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            discovery_socket.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
            discovery_socket.sendto(probe, ONVIF_MULTICAST_ADDRESS)
            deadline = time.monotonic() + timeout

            while len(devices) < MAX_ONVIF_DEVICES:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    break
                discovery_socket.settimeout(remaining)
                try:
                    payload, _ = discovery_socket.recvfrom(65535)
                except socket.timeout:
                    break

                device = _parse_probe_response(payload)
                if device:
                    devices[device["id"]] = device
    except OSError as exc:
        logger.warning("ONVIF discovery could not use the local network.")
        raise CameraDiscoveryError(
            "ONVIF discovery is unavailable on this network."
        ) from exc

    return list(devices.values())


def discover_onvif_devices(timeout=ONVIF_PROBE_TIMEOUT_SECONDS):
    return discover_onvif_cameras(timeout)


def _private_camera_networks():
    import psutil

    networks = {}
    interface_stats = psutil.net_if_stats()
    for interface, addresses in psutil.net_if_addrs().items():
        stats = interface_stats.get(interface)
        if stats is not None and not stats.isup:
            continue

        for address in addresses:
            if address.family != socket.AF_INET or not address.address or not address.netmask:
                continue
            try:
                interface_address = ipaddress.ip_interface(
                    f"{address.address}/{address.netmask}"
                )
            except ValueError:
                continue

            network = interface_address.network
            if (
                interface_address.ip.is_loopback
                or not interface_address.ip.is_private
                or network.num_addresses <= 1
            ):
                continue

            if network.num_addresses > MAX_ADDRESSES_PER_NETWORK:
                network = ipaddress.ip_network(
                    f"{interface_address.ip}/24",
                    strict=False,
                )

            networks[str(network)] = (network, interface_address.ip)

    return list(networks.values())[:MAX_NETWORKS_TO_SCAN]


def _probe_rtsp_port(host, port):
    try:
        with socket.create_connection(
            (str(host), port),
            timeout=NETWORK_SCAN_TIMEOUT_SECONDS,
        ) as connection:
            connection.settimeout(NETWORK_SCAN_TIMEOUT_SECONDS)
            connection.sendall(
                b"OPTIONS * RTSP/1.0\r\nCSeq: 1\r\nUser-Agent: AKS-VisionX\r\n\r\n"
            )
            try:
                response = connection.recv(1024)
            except (socket.timeout, OSError):
                response = b""
    except (OSError, socket.timeout):
        return None

    server = ""
    for line in response.decode("latin-1", errors="replace").splitlines():
        if line.lower().startswith("server:"):
            server = line.partition(":")[2].strip()[:100]
            break

    return {
        "id": f"rtsp-{host}:{port}",
        "name": server or f"RTSP camera ({host})",
        "manufacturer": "",
        "model": "",
        "host": str(host),
        "port": port,
        "connection_type": "RTSP",
        "protocol": "RTSP",
        "status": "RTSP service found",
        "stream_url": f"rtsp://{host}:{port}/",
    }


def discover_network_cameras():
    networks = _private_camera_networks()
    if not networks:
        return {
            "devices": [],
            "detail": "No active private IPv4 network was found to scan.",
            "networks_scanned": [],
        }

    targets = []
    for network, local_address in networks:
        targets.extend(
            (str(host), port)
            for host in network.hosts()
            if host != local_address
            for port in RTSP_PORTS
        )

    found = {}
    with ThreadPoolExecutor(max_workers=NETWORK_SCAN_WORKERS) as executor:
        futures = {
            executor.submit(_probe_rtsp_port, host, port): (host, port)
            for host, port in targets
        }
        for future in as_completed(futures):
            device = future.result()
            if device is not None:
                found[device["id"]] = device

    networks_scanned = [str(network) for network, _ in networks]
    devices = list(found.values())[:MAX_ONVIF_DEVICES]
    return {
        "devices": devices,
        "networks_scanned": networks_scanned,
        "detail": (
            f"Scanned {', '.join(networks_scanned)} for RTSP cameras. "
            f"Found {len(devices)} RTSP service(s)."
        ),
    }


def _validate_local_camera_host(host):
    host = str(host or "").strip()
    if not host or any(character in host for character in "/\\@?#"):
        raise CameraDiscoveryError("Enter a camera IP address or local hostname.")

    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        if not re.fullmatch(r"[A-Za-z0-9.-]{1,253}", host):
            raise CameraDiscoveryError("Enter a valid camera IP address or local hostname.")
        if not host.lower().endswith(".local"):
            raise CameraDiscoveryError("ONVIF requests are limited to local camera addresses.")
    else:
        if not (address.is_private or address.is_loopback or address.is_link_local):
            raise CameraDiscoveryError("ONVIF requests are limited to local camera addresses.")

    return host


def discover_onvif_stream(host, port, username, password):
    host = _validate_local_camera_host(host)
    try:
        port = int(port)
    except (TypeError, ValueError) as exc:
        raise CameraDiscoveryError("Enter a valid ONVIF port.") from exc
    if not 1 <= port <= 65535:
        raise CameraDiscoveryError("Enter a valid ONVIF port.")
    if not username or not password:
        raise CameraDiscoveryError("Enter the camera username and password.")

    try:
        from onvif import ONVIFCamera
        from zeep.transports import Transport

        transport = Transport(timeout=5, operation_timeout=5)
        camera = ONVIFCamera(
            host,
            port,
            username,
            password,
            transport=transport,
        )
        media = camera.create_media_service()
        profiles = media.GetProfiles()
        if not profiles:
            raise CameraDiscoveryError(
                "The ONVIF camera did not provide a media profile."
            )

        stream_setup = media.create_type("GetStreamUri")
        stream_setup.ProfileToken = profiles[0].token
        stream_setup.StreamSetup = {
            "Stream": "RTP-Unicast",
            "Transport": {"Protocol": "RTSP"},
        }
        stream_uri = media.GetStreamUri(stream_setup).Uri
    except CameraDiscoveryError:
        raise
    except Exception as exc:
        raise CameraDiscoveryError(
            "Could not read a stream profile. Check the ONVIF port and camera credentials."
        ) from exc

    parsed = urlsplit(str(stream_uri or ""))
    if parsed.scheme.lower() not in {"rtsp", "rtsps", "http", "https"} or not parsed.hostname:
        raise CameraDiscoveryError("The camera returned an unsupported stream URL.")

    netloc = parsed.hostname
    if ":" in netloc and not netloc.startswith("["):
        netloc = f"[{netloc}]"
    try:
        if parsed.port:
            netloc = f"{netloc}:{parsed.port}"
    except ValueError as exc:
        raise CameraDiscoveryError("The camera returned an invalid stream port.") from exc

    safe_query = "&".join(
        pair
        for pair in parsed.query.split("&")
        if pair and pair.split("=", 1)[0].lower() not in {
            "user", "username", "password", "pass", "token", "auth", "key"
        }
    )
    return urlunsplit(
        (
            parsed.scheme,
            netloc,
            parsed.path,
            safe_query,
            "",
        )
    )


def find_working_rtsp_stream(host, port, username="", password=""):
    host = _validate_local_camera_host(host)
    try:
        port = int(port)
    except (TypeError, ValueError) as exc:
        raise CameraDiscoveryError("Enter a valid RTSP port.") from exc
    if not 1 <= port <= 65535:
        raise CameraDiscoveryError("Enter a valid RTSP port.")

    if not _is_rtsp_port_reachable(host, port):
        raise CameraDiscoveryError(
            f"No RTSP service responded at {host}:{port}. Check the camera IP, "
            "RTSP port, and network connection."
        )

    import cv2

    for path in COMMON_RTSP_PATHS:
        stream_url = f"rtsp://{host}:{port}{path}"
        credentials = type(
            "CameraCredentials",
            (),
            {
                "username": username,
                "get_credential": lambda self: password,
            },
        )()
        capture = None
        try:
            authenticated_url = _authenticated_rtsp_url(
                credentials,
                stream_url,
            )
            capture = cv2.VideoCapture()
            opened = capture.open(
                authenticated_url,
                cv2.CAP_FFMPEG,
                [
                    cv2.CAP_PROP_OPEN_TIMEOUT_MSEC,
                    RTSP_OPEN_TIMEOUT_MILLISECONDS,
                    cv2.CAP_PROP_READ_TIMEOUT_MSEC,
                    RTSP_READ_TIMEOUT_MILLISECONDS,
                ],
            )
            if not opened or not capture.isOpened():
                continue
            ok, frame = capture.read()
            if ok and frame is not None:
                return {
                    "stream_url": stream_url,
                    "width": int(frame.shape[1]),
                    "height": int(frame.shape[0]),
                }
        except cv2.error:
            logger.info("RTSP stream path did not produce a frame for %s.", host)
        finally:
            if capture is not None:
                capture.release()

    raise CameraDiscoveryError(
        "No common stream path returned a video frame. Enter the camera's exact RTSP URL or check its vendor stream settings."
    )


def test(camera_type, host="", port=None, username="", password="", stream_url=""):
    connection_type = str(camera_type or "").strip().upper()
    if connection_type == "ONVIF":
        stream_url = discover_onvif_stream(
            host,
            port or 80,
            username,
            password,
        )
    elif connection_type in {"RTSP", "NVR", "OTHER"}:
        result = find_working_rtsp_stream(
            host,
            port or 554,
            username,
            password,
        )
        stream_url = result["stream_url"]
    elif connection_type == "LOCAL":
        devices = discover_local_cameras()
        if not devices:
            raise CameraDiscoveryError("No local camera returned a video frame.")
        stream_url = devices[0]["stream_url"]
    else:
        raise CameraDiscoveryError("Select a supported camera connection type.")

    return {
        "success": True,
        "reachable": True,
        "stream_url": stream_url,
        "message": "Camera connected successfully.",
    }


def _is_rtsp_port_reachable(host, port):
    try:
        with socket.create_connection(
            (host, port),
            timeout=RTSP_CONNECT_TIMEOUT_SECONDS,
        ):
            return True
    except OSError:
        return False


def _authenticated_rtsp_url(camera, stream_url):
    from urllib.parse import quote

    username = camera.username
    password = camera.get_credential()
    if not username or not password:
        return stream_url

    parsed = urlsplit(stream_url)
    netloc = f"{quote(username, safe='')}:{quote(password, safe='')}@{parsed.netloc}"
    return urlunsplit(
        (parsed.scheme, netloc, parsed.path, parsed.query, parsed.fragment)
    )
