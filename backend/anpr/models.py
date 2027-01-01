from django.db import models


class PlateRead(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Needs review"
        CONFIRMED = "CONFIRMED", "Confirmed"
        REJECTED = "REJECTED", "Rejected"

    organization = models.ForeignKey(
        "accounts.Organization",
        on_delete=models.CASCADE,
        related_name="plate_reads",
    )
    camera = models.ForeignKey(
        "cameras.Camera",
        on_delete=models.CASCADE,
        related_name="plate_reads",
    )
    vehicle_profile = models.ForeignKey(
        "events.VehicleProfile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="plate_reads",
    )
    plate_number = models.CharField(max_length=20)
    confidence = models.DecimalField(max_digits=5, decimal_places=4)
    tracking_id = models.CharField(max_length=100, blank=True)
    vehicle_bbox = models.JSONField(default=dict, blank=True)
    plate_bbox = models.JSONField(default=dict, blank=True)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
    )
    first_seen_at = models.DateTimeField()
    last_seen_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-last_seen_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["organization", "camera", "plate_number"],
                name="unique_plate_read_per_camera",
            )
        ]
        indexes = [
            models.Index(
                fields=["organization", "status", "-last_seen_at"],
                name="plate_org_status_time_idx",
            ),
        ]

    def __str__(self):
        return f"{self.plate_number} - {self.camera.name}"
