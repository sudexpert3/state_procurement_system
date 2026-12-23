import django_filters
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import filters, viewsets

from procurement.access import ScopedProcurementQueryset
from ..models import TreasuryPayment
from ..serializers import TreasuryPaymentSerializer
from ..services.payment_matching import build_article_payment_filter


class TreasuryPaymentFilter(django_filters.FilterSet):
    # Запрос фронтенда (2026-11-18): фильтр по произвольному периоду дат платежа —
    # существующие payment_year/quarter дают только грубый период (целый квартал).
    payment_date_after = django_filters.DateFilter(
        field_name='payment_date', lookup_expr='gte', label='Дата платежа с (включительно)',
    )
    payment_date_before = django_filters.DateFilter(
        field_name='payment_date', lookup_expr='lte', label='Дата платежа по (включительно)',
    )
    # Правка 2026-11-27 (запрос пользователя): были обычным авто-генерируемым django-filter
    # `ModelChoiceFilter` — точное совпадение ПРЯМОГО поля TreasuryPayment.economic_class/
    # functional_class. Это поле почти никогда не заполнено у платежей, привязанных к
    # договору (проверено на реальных данных — заполнено только у "свободных" платёжек),
    # поэтому фильтр отдавал ~1% реальной суммы (на статье 1.10.03.99: 10 088.87 из
    # 1 105 349.34, которые корректно считает `general_money_report._paid_actual()` — см.
    # CurrentStatus.md). Явно объявлены с `method=filter_noop` (сам по себе ничего не фильтрует
    # — реальное сопоставление ниже, в `filter_queryset()`, ОДНИМ вызовом сразу для обоих полей
    # через ту же `build_article_payment_filter()`, что уже использует `general_money_report.py`
    # — единая точка истины для "что считается платежом по этой статье", как и договорились
    # ранее про единый механизм фильтрации).
    economic_class = django_filters.NumberFilter(method='filter_noop', label='ID статьи ЭКР')
    functional_class = django_filters.NumberFilter(method='filter_noop', label='ID параграфа')

    class Meta:
        model = TreasuryPayment
        # internal_economic_class — оставлен автогенерируемым: он заполнен на самом платеже
        # и у договорных, и у свободных платёжек, точное совпадение по id корректно без моста.
        fields = [
            'contract', 'plan_item', 'payment_year', 'quarter', 'kind', 'departments',
            'economic_class', 'functional_class', 'internal_economic_class',
            'payment_date_after', 'payment_date_before',
        ]

    def filter_noop(self, queryset, name, value):
        return queryset

    def filter_queryset(self, queryset):
        queryset = super().filter_queryset(queryset)
        data = self.form.cleaned_data
        economic_class_id = data.get('economic_class')
        functional_class_id = data.get('functional_class')
        if economic_class_id is not None or functional_class_id is not None:
            queryset = queryset.filter(
                build_article_payment_filter(data.get('payment_year'), economic_class_id, functional_class_id)
            )
        return queryset


class TreasuryPaymentViewSet(ScopedProcurementQueryset, viewsets.ModelViewSet):
    """Эндпоинт для регистрации фактических оплат — как по договорам, так и
    "свободных" платёжек, относящихся на статью расходов напрямую (Этап 4.1)"""
    queryset = TreasuryPayment.objects.all().prefetch_related(
        'departments',
        'contract__items__plan_share__department',
        'contract__items__plan_share__budget_cost__plan_item__details',
    ).select_related(
        'contract', 'contract__plan_item', 'plan_item', 'kind', 'internal_economic_class',
        'economic_class', 'functional_class', 'program_class',
    )
    serializer_class = TreasuryPaymentSerializer
    filter_backends = [DjangoFilterBackend, filters.SearchFilter]
    filterset_class = TreasuryPaymentFilter
    # Запрос фронтенда (2026-11-18): поиск по примечанию — по аналогии с /api/contracts/.
    search_fields = ['notice']
