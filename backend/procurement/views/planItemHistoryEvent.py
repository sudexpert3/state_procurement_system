from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import viewsets
from rest_framework.permissions import AllowAny

from procurement.models import PlanItemHistoryEvent, PlanItemHistoryEventType
from procurement.permissions import has_capability
from procurement.serializers import PlanItemHistoryEventSerializer, PlanItemHistoryEventTypeSerializer


class PlanItemHistoryEventTypeViewSet(viewsets.ModelViewSet):
    """Справочник видов событий (кнопки на вкладке «История реализации») — чтение всем,
    правка справочника — тот же круг ролей, что управляет самими событиями."""
    queryset = PlanItemHistoryEventType.objects.all()
    serializer_class = PlanItemHistoryEventTypeSerializer
    permission_classes = [AllowAny]
    pagination_class = None

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update', 'destroy'):
            return [has_capability('plan_item_history_manage')()]
        return [AllowAny()]


class PlanItemHistoryEventViewSet(viewsets.ModelViewSet):
    """Вкладка «История реализации» (2026-11-27, запрос пользователя): создание — AllowAny
    (закупщик добавляет события по кнопкам, как и весь остальной API сейчас), правка/удаление
    — только финансист/админ (CAPABILITIES['plan_item_history_manage'])."""
    queryset = PlanItemHistoryEvent.objects.all().select_related('event_type')
    serializer_class = PlanItemHistoryEventSerializer
    permission_classes = [AllowAny]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['plan_item']

    def get_permissions(self):
        if self.action in ('update', 'partial_update', 'destroy'):
            return [has_capability('plan_item_history_manage')()]
        return [AllowAny()]
