from django.shortcuts import get_object_or_404
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import viewsets
from rest_framework.exceptions import PermissionDenied

from procurement.access import (
    ProcurementAccess, ScopedProcurementQueryset, buyer_positions, restricted_profile,
)
from procurement.models import PlanItemHistoryEvent, PlanItemHistoryEventType
from procurement.permissions import has_capability
from procurement.serializers import PlanItemHistoryEventSerializer, PlanItemHistoryEventTypeSerializer


class PlanItemHistoryEventTypeViewSet(viewsets.ModelViewSet):
    """Справочник видов событий (кнопки на вкладке «История реализации») — чтение всем,
    правка справочника — тот же круг ролей, что управляет самими событиями."""
    queryset = PlanItemHistoryEventType.objects.all()
    serializer_class = PlanItemHistoryEventTypeSerializer
    pagination_class = None

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update', 'destroy'):
            return [has_capability('plan_item_history_manage')()]
        return [ProcurementAccess()]


class PlanItemHistoryEventViewSet(ScopedProcurementQueryset, viewsets.ModelViewSet):
    """События реализации позиции плана."""
    queryset = PlanItemHistoryEvent.objects.all().select_related('event_type', 'user')
    serializer_class = PlanItemHistoryEventSerializer
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['plan_item']

    def get_permissions(self):
        if restricted_profile(self.request.user):
            return [ProcurementAccess()]
        if self.action in ('update', 'partial_update', 'destroy'):
            return [has_capability('plan_item_history_manage')()]
        return [ProcurementAccess()]

    def perform_create(self, serializer):
        profile = restricted_profile(self.request.user)
        if profile is not None:
            get_object_or_404(buyer_positions(profile), pk=serializer.validated_data['plan_item'].pk)
        serializer.save()

    def perform_update(self, serializer):
        profile = restricted_profile(self.request.user)
        event = serializer.instance
        if profile is not None:
            get_object_or_404(buyer_positions(profile), pk=event.plan_item_id)
            if event.user_id != self.request.user.pk:
                raise PermissionDenied('Можно изменить только свою запись истории.')
            if serializer.validated_data.get('plan_item', event.plan_item).pk != event.plan_item_id:
                raise PermissionDenied('Нельзя перенести запись истории на другую позицию.')
        serializer.save()
