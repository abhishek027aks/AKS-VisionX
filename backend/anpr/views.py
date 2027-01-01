from django.db import transaction
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from api.organization import organization_queryset
from api.permissions import IsAdminOrSuperAdmin, IsOperatorOrAbove, IsViewerOrAbove
from events.models import VehicleProfile

from .models import PlateRead
from .serializers import PlateReadSerializer


class PlateReadViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = PlateReadSerializer

    def get_queryset(self):
        queryset = (
            PlateRead.objects
            .select_related("camera", "vehicle_profile", "organization")
            .all()
        )
        status_filter = self.request.query_params.get("status")
        if status_filter:
            queryset = queryset.filter(status=status_filter.upper())
        camera_filter = self.request.query_params.get("camera")
        if camera_filter:
            queryset = queryset.filter(camera_id=camera_filter)
        return organization_queryset(queryset, self.request.user)

    def get_permissions(self):
        if self.action in ["list", "retrieve"]:
            permission_classes = [IsViewerOrAbove]
        elif self.action == "review":
            permission_classes = [IsOperatorOrAbove]
        else:
            permission_classes = [IsAdminOrSuperAdmin]
        return [permission() for permission in permission_classes]

    @transaction.atomic
    @action(detail=True, methods=["post"])
    def review(self, request, pk=None):
        plate_read = self.get_object()
        decision = str(request.data.get("decision", "")).upper()
        if decision not in {"CONFIRM", "REJECT"}:
            raise ValidationError(
                {"decision": "Use CONFIRM or REJECT."}
            )
        if plate_read.status != PlateRead.Status.PENDING:
            raise ValidationError(
                {"status": "This plate read has already been reviewed."}
            )

        if decision == "REJECT":
            plate_read.status = PlateRead.Status.REJECTED
            plate_read.save(update_fields=["status", "updated_at"])
            return Response(PlateReadSerializer(plate_read).data)

        profile = (
            VehicleProfile.objects
            .filter(
                organization=plate_read.organization,
                registration_number=plate_read.plate_number,
            )
            .first()
        )
        if profile is None:
            profile = VehicleProfile.objects.create(
                organization=plate_read.organization,
                name=plate_read.plate_number,
                category=VehicleProfile.Category.OTHER,
                vehicle_type=VehicleProfile.VehicleType.OTHER,
                registration_number=plate_read.plate_number,
                is_known=True,
                is_active=True,
                notes="Created from a reviewed Indian ANPR plate read.",
            )

        plate_read.vehicle_profile = profile
        plate_read.status = PlateRead.Status.CONFIRMED
        plate_read.save(
            update_fields=[
                "vehicle_profile",
                "status",
                "updated_at",
            ]
        )
        return Response(PlateReadSerializer(plate_read).data)
