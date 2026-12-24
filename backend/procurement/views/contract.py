import datetime

import django_filters
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import filters, viewsets

from procurement.access import ProcurementAccess, ScopedProcurementQueryset, restricted_profile

from django.db.models import Exists, OuterRef, Prefetch, Q

from core.choices import PlanItemStatus
from ..filters import CombinedRelationFilterSetMixin
from ..serializers import ContractSerializer
from ..serializers.contract import ContractWriteSerializer
from ..models import Contract, ContractItem
from ..permissions import has_capability
from ..services import get_current_date


class ContractFilter(CombinedRelationFilterSetMixin, django_filters.FilterSet):
    # Обратной связи Contract -> PlanItem нет как поля модели (только через
    # items.plan_share.budget_cost.plan_item) — именованный фильтр нужен, чтобы
    # фронтенд мог запросить договоры конкретного пункта плана без вытягивания
    # всего реестра договоров и фильтрации на клиенте.
    plan_item = django_filters.NumberFilter(
        method='filter_plan_item',
        label='ID пункта плана (PlanItem)',
    )
    # Запрос фронтенда (правка 2026-11-17, CurrentStatus.md): была хотя бы одна
    # оплата по договору или нет. У Contract нет своего поля-признака — это
    # Exists-проверка по обратной связи treasury_payments.
    has_payments = django_filters.BooleanFilter(
        method='filter_has_payments', label='Есть хотя бы одна оплата',
    )
    # Запрос пользователя (2026-11-18): найти договоры, у которых срок исполнения
    # (planned_delivery_date) скоро истекает — N дней на выбор фронтенда, а не жёстко
    # зашитые 5 дней из Contract.is_urgent_warning (тот порог — для "критического"
    # значка в колонке, это отдельный, более узкий случай). Уже просроченные
    # (planned_delivery_date < сегодня) сюда не попадают — это "просрочено", а не
    # "скоро истекает".
    expiring_within_days = django_filters.NumberFilter(
        method='filter_expiring_within_days',
        label='Срок исполнения истекает в течение N дней (включая сегодня)',
    )
    # Запрос фронтенда (CurrentStatus.md, 2026-11-21, следом за тем же фильтром у
    # /api/plan_items/): подразделение договора определяется через спецификацию
    # (ContractItem.plan_share.department) — у одного договора может быть несколько
    # строк спецификации с разными подразделениями.
    #
    # Этот фильтр и три следующих (economic_class/functional_class/internal_economic_class)
    # перечислены в combined_relation_fields ниже (правка 2026-11-27, CombinedRelationFilterSetMixin,
    # ../filters.py) — все заданные одновременно условия должны выполняться на ОДНОЙ строке
    # спецификации (ContractItem), а не "где-то у договора нашлась строка под каждое условие
    # по отдельности". До этой правки фильтры применялись НЕЗАВИСИМО (каждый — свой JOIN) —
    # на реальных данных это давало инфлированную сумму в "Договоры" при фильтре по статье ЭКР
    # для договора, часть строк которого относится к ДРУГИМ статьям (пример — 36лп/26,
    # 36лп/26/1, см. CurrentStatus.md).
    department = django_filters.NumberFilter(
        field_name='items__plan_share__department',
        label='ID подразделения (через спецификацию договора)',
    )
    # Запрос пользователя (2026-11-26): фильтры по статье ЭКР/параграфу/внутреннему коду
    # ЭКР — та же цепочка, что и у department выше (у Contract нет своих полей
    # классификации, они на BudgetCosts строки плана через спецификацию договора).
    economic_class = django_filters.NumberFilter(
        field_name='items__plan_share__budget_cost__economic_class',
        label='ID статьи ЭКР (через спецификацию договора)',
    )
    functional_class = django_filters.NumberFilter(
        field_name='items__plan_share__budget_cost__functional_class',
        label='ID параграфа (через спецификацию договора)',
    )
    internal_economic_class = django_filters.NumberFilter(
        field_name='items__plan_share__budget_cost__internal_economic_class',
        label='ID внутреннего кода ЭКР (через спецификацию договора)',
    )
    # Запрос пользователя (2026-11-27): селект года на "Договорах" (по умолчанию — текущий,
    # дефолт — решение фронтенда, тот же приём, что у general-money-tab.tsx). Год — поле самой
    # строки спецификации (ContractItem.year, "Год позиции договора"), а НЕ год подписания
    # договора (Contract.contract_date) — так согласуется с multi_year_reservation.py и с
    # committed_obligations в general_money_report.py (тот требует ci.year=year), и так
    # закрывается ранее найденный остаточный разрыв сумм "Договоров" vs "Общие деньги" на
    # строках 2027/2028 года у многолетних договоров (CurrentStatus.md, разбор 1.10.10.99).
    year = django_filters.NumberFilter(
        field_name='items__year', label='Год договора',
    )
    combined_relation_fields = (
        'department', 'economic_class', 'functional_class', 'internal_economic_class', 'year',
    )
    # Правка 2026-11-27: без этого договор проходил фильтр по статье ЭКР через строку
    # спецификации, чья BudgetCosts уже ARCHIVE (заменена более новой версией при
    # пересчёте/калибровке лимитов) — на реальных данных договор № 235 (budget_cost.id=1312,
    # ARCHIVE) инфлировал сумму "Договоров" на 1888.19 относительно "Общие деньги"
    # (general_money_report.compute_general_money_report — тот же ACTIVE-фильтр уже был).
    combined_relation_extra_kwargs = {
        'items__plan_share__status': PlanItemStatus.ACTIVE,
        'items__plan_share__budget_cost__status': PlanItemStatus.ACTIVE,
    }

    class Meta:
        model = Contract
        fields = [
            'supplier', 'plan_item', 'has_payments', 'expiring_within_days', 'department',
            'economic_class', 'functional_class', 'internal_economic_class', 'year',
        ]

    def apply_combined_relation_filters(self, queryset, conditions):
        if conditions.keys() != {'items__year'}:
            return super().apply_combined_relation_filters(queryset, conditions)
        value = conditions['items__year']
        specification = ContractItem.objects.filter(
            contract_id=OuterRef('pk'), year=value,
            plan_share__status=PlanItemStatus.ACTIVE,
            plan_share__budget_cost__status=PlanItemStatus.ACTIVE,
        )
        intake_year = (
            Q(plan_item__plan_purchase__year=value)
            | Q(plan_item__isnull=True, received_date__year=value)
            | Q(plan_item__isnull=True, received_date__isnull=True, contract_date__year=value)
        )
        return queryset.filter(
            Exists(specification) | (Q(items__isnull=True) & intake_year)
        )

    def filter_plan_item(self, queryset, name, value):
        specification = ContractItem.objects.filter(
            contract_id=OuterRef('pk'),
            plan_share__budget_cost__plan_item_id=value,
        )
        return queryset.filter(Q(plan_item_id=value, items__isnull=True) | Exists(specification))

    def filter_has_payments(self, queryset, name, value):
        if value:
            return queryset.filter(treasury_payments__isnull=False)
        return queryset.filter(treasury_payments__isnull=True)

    def filter_expiring_within_days(self, queryset, name, value):
        today = get_current_date()
        return queryset.filter(
            planned_delivery_date__gte=today,
            planned_delivery_date__lte=today + datetime.timedelta(days=int(value)),
        )


@extend_schema_view(
    create=extend_schema(responses={201: ContractSerializer}),
    update=extend_schema(responses=ContractSerializer),
    partial_update=extend_schema(responses=ContractSerializer),
)
class ContractViewSet(ScopedProcurementQueryset, viewsets.ModelViewSet):
    """Эндпоинт управления и казначейского контроля реестра договоров ГКСЭ"""
    queryset = Contract.objects.all().prefetch_related(
        # select_related вглубь plan_share — иначе ContractItemSerializer.department_detail/
        # economic_class_detail/internal_economic_class_detail (запрос фронтенда 2026-11-18)
        # дадут N+1 запросов на каждую строку спецификации каждого договора.
        Prefetch('items', queryset=ContractItem.objects.select_related(
            'plan_share__department', 'plan_share__budget_cost__economic_class',
            'plan_share__budget_cost__internal_economic_class',
            'plan_share__budget_cost__plan_item__plan_purchase',
        )),
        'treasury_payments', 'quarterly_finances',
    ).select_related('supplier', 'procurement_method_detail').prefetch_related(
        'treasury_payments__kind',
    ).distinct()
    serializer_class = ContractSerializer

    def get_serializer_class(self):
        if self.action in ('create', 'update', 'partial_update'):
            return ContractWriteSerializer
        return super().get_serializer_class()

    def get_permissions(self):
        if self.action == 'create' and restricted_profile(self.request.user):
            return [ProcurementAccess()]
        if self.action in ('create', 'update', 'partial_update', 'destroy'):
            return [has_capability('edit_contracts')()]
        return [ProcurementAccess()]

    filter_backends = [DjangoFilterBackend, filters.SearchFilter]
    filterset_class = ContractFilter
    # Запрос фронтенда (правка 2026-11-17): текстовый поиск по наименованию
    # (ContractItem.title — у самого Contract нет поля "наименование"), номеру
    # договора и поставщику — строка поиска в разделе "Договоры".
    search_fields = [
        'number', 'supplier__name', 'items__title',
        'items__plan_share__budget_cost__plan_item__num', 'plan_item__num',
    ]
