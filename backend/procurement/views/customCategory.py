from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import filters, viewsets

from procurement.access import ProcurementAccess

from procurement.models import CustomCategory
from procurement.permissions import has_capability
from procurement.serializers import CustomCategorySerializer


class CustomCategoryViewSet(viewsets.ModelViewSet):
    """Справочник кастомных категорий внутренних кодов ЭКР (2026-11-27, запрос пользователя,
    страница «Распределение лимитов») — произвольная группировка, заданная финансистом, не
    связанная с естественной иерархией InternalEconomicClassifier."""
    queryset = CustomCategory.objects.all().prefetch_related('internal_codes')
    serializer_class = CustomCategorySerializer
    permission_classes = [ProcurementAccess]
    pagination_class = None
    filter_backends = [DjangoFilterBackend, filters.SearchFilter]
    search_fields = ['name']
    filterset_fields = ['is_active']

    def get_permissions(self):
        # Чтение — всем (как и остальные справочники ЭКР); запись — тот же круг ролей, что
        # уже управляет "Распределением лимитов" (financier/admin), не плодим новую capability.
        if self.action in ('create', 'update', 'partial_update', 'destroy'):
            return [has_capability('department_limits')()]
        return [ProcurementAccess()]
