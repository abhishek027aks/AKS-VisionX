import re
import threading
from decimal import Decimal

from django.db import close_old_connections, transaction
from django.utils import timezone

from .models import PlateRead

INDIAN_PLATE_PATTERNS = (
    re.compile(r"^[A-Z]{2}[0-9]{1,2}[A-Z]{1,3}[0-9]{4}$"),
    re.compile(r"^[0-9]{2}BH[0-9]{4}[A-Z]{1,2}$"),
)
OCR_ALLOWLIST = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
MINIMUM_OCR_CONFIDENCE = 0.35

_reader = None
_reader_lock = threading.RLock()


def normalize_indian_plate(text):
    normalized = re.sub(r"[^A-Z0-9]", "", str(text).upper())
    if not any(pattern.fullmatch(normalized) for pattern in INDIAN_PLATE_PATTERNS):
        return None
    return normalized


def get_reader():
    global _reader

    with _reader_lock:
        if _reader is None:
            import easyocr

            _reader = easyocr.Reader(
                ["en"],
                gpu=False,
                download_enabled=True,
            )
        return _reader


def _normalized_box(points, offset_x, offset_y, frame_width, frame_height):
    left = min(point[0] for point in points) + offset_x
    top = min(point[1] for point in points) + offset_y
    right = max(point[0] for point in points) + offset_x
    bottom = max(point[1] for point in points) + offset_y
    return {
        "x": round(left / frame_width, 6),
        "y": round(top / frame_height, 6),
        "width": round((right - left) / frame_width, 6),
        "height": round((bottom - top) / frame_height, 6),
    }


def find_plate_candidates(frame, detections, reader):
    frame_height, frame_width = frame.shape[:2]
    candidates = {}

    for detection in detections:
        if detection.object_type != "VEHICLE":
            continue

        x = float(detection.bbox_x or 0)
        y = float(detection.bbox_y or 0)
        width = float(detection.bbox_width or 0)
        height = float(detection.bbox_height or 0)
        x1 = max(0, int(x * frame_width))
        y1 = max(0, int(y * frame_height))
        x2 = min(frame_width, int((x + width) * frame_width))
        y2 = min(frame_height, int((y + height) * frame_height))

        if x2 - x1 < 50 or y2 - y1 < 24:
            continue

        with _reader_lock:
            results = reader.readtext(
                frame[y1:y2, x1:x2],
                detail=1,
                paragraph=False,
                allowlist=OCR_ALLOWLIST,
            )

        for result in results:
            if len(result) < 3:
                continue
            plate_number = normalize_indian_plate(result[1])
            confidence = float(result[2])
            if (
                plate_number is None
                or confidence < MINIMUM_OCR_CONFIDENCE
            ):
                continue

            candidate = {
                "plate_number": plate_number,
                "confidence": confidence,
                "tracking_id": detection.tracking_id or "",
                "vehicle_bbox": {
                    "x": round(x1 / frame_width, 6),
                    "y": round(y1 / frame_height, 6),
                    "width": round((x2 - x1) / frame_width, 6),
                    "height": round((y2 - y1) / frame_height, 6),
                },
                "plate_bbox": _normalized_box(
                    result[0],
                    x1,
                    y1,
                    frame_width,
                    frame_height,
                ),
            }
            previous = candidates.get(plate_number)
            if previous is None or confidence > previous["confidence"]:
                candidates[plate_number] = candidate

    return list(candidates.values())


@transaction.atomic
def save_plate_candidates(camera, candidates, occurred_at=None):
    occurred_at = occurred_at or timezone.now()
    saved = []

    for candidate in candidates:
        plate_read, created = PlateRead.objects.get_or_create(
            organization=camera.organization,
            camera=camera,
            plate_number=candidate["plate_number"],
            defaults={
                "confidence": Decimal(f'{candidate["confidence"]:.4f}'),
                "tracking_id": candidate["tracking_id"],
                "vehicle_bbox": candidate["vehicle_bbox"],
                "plate_bbox": candidate["plate_bbox"],
                "first_seen_at": occurred_at,
                "last_seen_at": occurred_at,
            },
        )
        if not created:
            plate_read.last_seen_at = occurred_at
            plate_read.confidence = Decimal(
                f'{candidate["confidence"]:.4f}'
            )
            plate_read.tracking_id = candidate["tracking_id"]
            plate_read.vehicle_bbox = candidate["vehicle_bbox"]
            plate_read.plate_bbox = candidate["plate_bbox"]
            plate_read.save(
                update_fields=[
                    "last_seen_at",
                    "confidence",
                    "tracking_id",
                    "vehicle_bbox",
                    "plate_bbox",
                    "updated_at",
                ]
            )
        saved.append(plate_read)
    return saved


def process_anpr_frame(camera, frame, detections):
    close_old_connections()
    try:
        candidates = find_plate_candidates(
            frame,
            detections,
            get_reader(),
        )
        return save_plate_candidates(camera, candidates)
    finally:
        close_old_connections()
