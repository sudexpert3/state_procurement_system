from rest_framework import viewsets, filters
from rest_framework.permissions import AllowAny
from django_filters.rest_framework import DjangoFilterBackend

from procurement.models import BudgetCosts, InternalEconomicClassifier
from procurement.serializers import InternalEconomicClassifierSerializer, InternalEconomicClassifierTreeSerializer


class InternalEconomicClassifierViewSet(viewsets.ModelViewSet):
    queryset = InternalEconomicClassifier.objects.all().select_related('parent')
    serializer_class = InternalEconomicClassifierSerializer
    permission_classes = [AllowAny]
    pagination_class = None
    filter_backends = [DjangoFilterBackend, filters.SearchFilter]
    search_fields = ['code', 'name']
    filterset_fields = ['parent', 'is_active']

    def get_serializer_class(self):
        """
        Динамический выбор сериализатора. По умолчанию возвращает сериализатор вложенного дерева.
        Если в GET-запросе передан флаг ?list=true, бэкенд возвращает плоский список.

        Правка 2026-11-27 (запрос пользователя, п.6): ?economic_class=<id> сужает список до
        внутренних кодов, которые ХОТЬ РАЗ встречались в BudgetCosts с этой статьёй (любой
        год) — подтверждено пользователем: без новой модели-связки, из фактических данных,
        тот же принцип, что уже в services/payment_matching.py. Всегда форсирует ПЛОСКИЙ
        список при наличии этого параметра — фронтенд для сужающих селектов всё равно всегда
        сводит дерево к листьям на клиенте (см. CurrentStatus.md), поэтому отдавать дерево под
        этот параметр смысла не имеет."""
        if self.request.query_params.get('economic_class') or self.request.query_params.get('list', 'false') == 'true':
            return InternalEconomicClassifierSerializer
        return InternalEconomicClassifierTreeSerializer

    def get_queryset(self):
        if not self.request:
            return super().get_queryset()

        economic_class_id = self.request.query_params.get('economic_class')
        if economic_class_id:
            internal_ids = BudgetCosts.objects.filter(
                economic_class_id=economic_class_id, internal_economic_class__isnull=False,
            ).values_list('internal_economic_class_id', flat=True).distinct()
            return InternalEconomicClassifier.objects.filter(pk__in=list(internal_ids), is_active=True)

        is_flat_list = self.request.query_params.get('list', 'false').lower() == 'true'
        if is_flat_list:
            return super().get_queryset()

        return InternalEconomicClassifier.objects.filter(is_active=True, parent__isnull=True).prefetch_related('sub_codes')