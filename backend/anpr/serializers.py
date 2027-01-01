from rest_framework import serializers

from .models import PlateRead


class PlateReadSerializer(serializers.ModelSerializer):
    camera_name = serializers.CharField(
        source="camera.name",
        read_only=True,
    )
    vehicle_name = serializers.CharField(
        source="vehicle_profile.name",
        read_only=True,
        allow_null=True,
    )

    class Meta:
        model = PlateRead
        fields = [
            "id",
            "camera",
            "camera_name",
            "vehicle_profile",
            "vehicle_name",
            "plate_number",
            "confidence",
            "tracking_id",
            "vehicle_bbox",
            "plate_bbox",
            "status",
            "first_seen_at",
            "last_seen_at",
        ]
        read_only_fields = fields
