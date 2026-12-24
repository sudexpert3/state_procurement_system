from django.db import models
from django.db.models.functions import Coalesce, RowNumber
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import viewsets, filters
from rest_framework.decorators import action

from procurement.access import ScopedProcurementQueryset
from rest_framework.response import Response

from core.choices import ChangeRequestKind, ChangeRequestStatus, PlanItemStatus
from procurement.models import ChangeRequest, Purchases, PlanItem, PlanItemDetail, BudgetCosts, Contract, ContractItem
from procurement.serializers import PlanItemSerializer, PlanItemShortSerializer, PlanItemFullSerializer
from procurement.serializers.planItemCreate import PlanItemCreateSerializer
from procurement.serializers.plan_item_change import PlanItemChangeSerializer


def _parse_id(raw_value):
    """int(float(x)) вместо int(x) — ?buyer=5.0 (не наш случай, но на всякий) не упадёт,
    а нечисловое значение (например "NaN", "undefined") трактуется как "параметр не
    задан", а не как 500 от ORM на FK-лукапе."""
    if raw_value is None or str(raw_value).strip() == '':
        return None
    try:
        return int(float(raw_value))
    except (TypeError, ValueError):
        return None


def _latest_archived_budgets():
    return BudgetCosts.objects.filter(
        status=PlanItemStatus.ARCHIVE,
        plan_item__is_active=False,
    ).annotate(
        version_rank=models.Window(
            expression=RowNumber(),
            partition_by=[
                'plan_item_id', 'year', 'budget_code', 'functional_class_id',
                'economic_class_id', 'functional_code', 'economic_code',
            ],
            order_by=models.F('pk').desc(),
        ),
    ).filter(version_rank=1)


def _with_archived_financing(queryset, archived_budgets):
    return queryset.prefetch_related(
        models.Prefetch(
            'details',
            queryset=PlanItemDetail.objects.filter(
                status=PlanItemStatus.ARCHIVE, plan_item__is_active=False,
            ).select_related('val_unit').order_by('-pk')[:1],
            to_attr='archived_plan_details_prefetched',
        ),
        models.Prefetch(
            'budget_costs',
            queryset=archived_budgets.select_related(
                'internal_economic_class', 'functional_class', 'economic_class',
                'program_class',
            ).order_by('year', 'pk'),
            to_attr='archived_budget_costs_prefetched',
        ),
    )


@extend_schema_view(list=extend_schema(parameters=[
    OpenApiParameter(
        'beneficiary_departments',
        type=str,
        description='Идентификаторы подразделений-бенефициаров через запятую.',
    ),
]))
class PlanItemViewSet(ScopedProcurementQueryset, viewsets.ModelViewSet):
    """
    Эндпоинт управления неизменяемыми мастер-записями позиций годового плана ГПЗ.
    Обеспечивает сквозной оперативный контроль лимитов и кассового исполнения обязательств.
    """
    filter_backends = [DjangoFilterBackend, filters.SearchFilter]
    search_fields = ['num', 'details__title', 'details__okrb']
    # filterset_fields = ['is_public', 'plan_purchase', 'plan_purchase__year']

    def get_queryset(self):
        """Оптимизируем SQL-запросы в зависимости от действия.

        2026-11-06: фронт пожаловался на медленный `/api/plan_items/` (~2.3с даже на
        странице из 20 строк, ~9с на весь год) — профилирование показало классический
        N+1: `PlanItemShortSerializer.get_economic_details()`/`get_contracts()` игнорировали
        уже подготовленный здесь префетч и переспрашивали БД на КАЖДУЮ позицию плана, а
        `BudgetCostsForShortItemSerializer` внутри них — ещё по 2-3 запроса на КАЖДУЮ строку
        бюджета (plan_item, его details, internal_economic_class). См. подробный разбор и
        итоговые цифры в CurrentStatus.md, Этап 4.6. Здесь — подготовка под фикс в
        сериализаторе: select_related на вложенный ЭКР-код внутри префетча budget_costs
        (чтобы BudgetCostsForShortItemSerializer.internal_economic_class_detail не делал
        отдельный запрос на каждую строку) и annotate has_contracts одним SQL-подзапросом
        на весь список сразу (вместо отдельного .exists() на каждую позицию в get_contracts).
        """
        def with_default_budget_prefetch(qs):
            """Префетч ВСЕХ активных строк бюджета позиции (без срезки по коду статьи) —
            действие по умолчанию, когда фильтр по коду ЭКР не задан."""
            return qs.prefetch_related(
                models.Prefetch(
                    'budget_costs',
                    queryset=BudgetCosts.objects.filter(status=PlanItemStatus.ACTIVE).select_related(
                        'internal_economic_class', 'functional_class', 'economic_class',
                    ),
                    to_attr='active_budget_costs_prefetched',
                )
            )

        specification_contract_ids = ContractItem.objects.filter(
            plan_share__budget_cost__plan_item_id=models.OuterRef(models.OuterRef('pk')),
        ).values('contract_id')
        has_specification = models.Exists(
            ContractItem.objects.filter(contract_id=models.OuterRef('pk'))
        )
        contracts = Contract.objects.filter(
            (models.Q(plan_item_id=models.OuterRef('pk')) & ~has_specification)
            | models.Q(pk__in=specification_contract_ids)
        ).order_by()
        queryset = PlanItem.objects.prefetch_related(
            models.Prefetch(
                'details',
                queryset=PlanItemDetail.objects.filter(status=PlanItemStatus.ACTIVE),
                to_attr='active_plan_item_detail_prefetched'
            ),
        ).annotate(
            has_contracts=models.Exists(contracts),
            contracts_count=Coalesce(
                models.Subquery(
                    contracts.annotate(group=models.Value(1)).values('group')
                    .annotate(count=models.Count('pk')).values('count'),
                    output_field=models.IntegerField(),
                ),
                0,
            ),
        )

        if not self.request:
            return with_default_budget_prefetch(queryset).all()

        if self.action == 'list':
            pending_positions = ChangeRequest.objects.filter(
                kind=ChangeRequestKind.PLAN_ITEM_CREATION,
                plan_item__isnull=False,
            ).exclude(status=ChangeRequestStatus.APPROVED).values('plan_item_id')
            queryset = queryset.exclude(is_active=False, pk__in=pending_positions)
            params = self.request.query_params
            has_contracts = params.get('has_contracts')
            if has_contracts in ('true', 'false'):
                queryset = queryset.filter(has_contracts=has_contracts == 'true')

            purchase_id = params.get('purchase', None)

            if purchase_id:
                try:
                    purchase_id = int(str(purchase_id).strip())
                except (ValueError, TypeError):
                    return PlanItem.objects.none()
            else:
                latest_purchase = Purchases.objects.order_by('-id').first()
                if latest_purchase:
                    purchase_id = latest_purchase.id
                else:
                    return PlanItem.objects.none()

            queryset = queryset.filter(plan_purchase_id=purchase_id)

            # Запрос пользователя (CurrentStatus.md, 2026-11-24): селект категорий пунктов
            # плана для реестра закупок — "все/активная/публикуемая/не публикуемая/
            # исключена", по умолчанию "активная" (= is_active=True независимо от is_public,
            # тот же смысл, что раньше был у дефолта старого булевого `is_active`, который
            # этот параметр заменяет собой; `is_active` оставлен ниже для обратной
            # совместимости, если его где-то уже дёргают вручную — curl/скрипты).
            status_category = params.get('status_category', None)
            if status_category:
                status_category = status_category.strip().lower()
                if status_category == 'public':
                    queryset = queryset.filter(is_active=True, is_public=True)
                elif status_category == 'non_public':
                    queryset = queryset.filter(is_active=True, is_public=False)
                elif status_category == 'excluded':
                    queryset = queryset.filter(is_active=False)
                elif status_category == 'all':
                    pass
                else:  # 'active' и любое нераспознанное значение — безопасный дефолт
                    queryset = queryset.filter(is_active=True)
            elif params.get('is_active', 'true').strip().lower() == 'false':
                pass  # старый параметр: is_active=false — без фильтра (эквивалент 'all')
            else:
                queryset = queryset.filter(is_active=True)  # старый дефолт и дефолт нового параметра совпадают

            # Фильтры по кодам ЭКР запрошены фронтендом для реестра закупок —
            # бьём по активным BudgetCosts позиции (несколько строк бюджета на
            # разные года/статьи у одной позиции — обычный случай).
            functional_code = params.get('functional_code', None)
            economic_code = params.get('economic_code', None)
            internal_economic_code = params.get('internal_economic_code', None)

            budget_costs_conditions = {}
            if functional_code:
                # 2026-11-26: было `functional_code=...` — денормализованная строка "как
                # пришло с goszakupki.by", заполняется ТОЛЬКО синхронизацией с порталом
                # (BudgetCostsImportSerializer). У строк бюджета, созданных иначе
                # (внутренний реестр "2026-INTERNAL-...", import_reestr26.py), эта строка
                # всегда NULL, хотя каноническая FK `functional_class` заполнена — такие
                # позиции никогда не попадали под фильтр, даже когда реально относятся к
                # выбранному коду (тот же баг, что и в отображении, см.
                # BudgetCostsForShortItemSerializer). Фильтр по FK (`code_api` — то же
                # значение, что отдаёт `/api/functional_code/`, источник значений для
                # самого select'а на фронте) покрывает оба случая.
                budget_costs_conditions['functional_class__code_api'] = functional_code
            if economic_code:
                budget_costs_conditions['economic_class__code_api'] = economic_code
            if internal_economic_code:
                budget_costs_conditions['internal_economic_class__code'] = internal_economic_code

            has_article_filter = bool(functional_code or economic_code or internal_economic_code)

            # Правка 2026-11-17 (CurrentStatus.md): отображение позиции (aggregated_cost/
            # economic_details) должно оставаться ПОЛНЫМ и объективным независимо от
            # фильтра — пользователь явно попросил вернуть это после предыдущего фикса
            # (тот по ошибке урезал и отображение, а не только футер). Фильтр по коду ЭКР
            # теперь влияет только на: (1) какие позиции попадают в список — через
            # .filter() ниже, и (2) отдельные поля matched_cost/matched_details — только
            # под них префетч режется по фильтру, для футера реестра (сумма внизу должна
            # соответствовать активному фильтру, см. PlanItemShortSerializer).
            queryset = with_default_budget_prefetch(queryset)
            archived_budgets = None
            if status_category in ('excluded', 'all') or (
                not status_category and params.get('is_active', '').strip().lower() == 'false'
            ):
                archived_budgets = _latest_archived_budgets()
                queryset = _with_archived_financing(queryset, archived_budgets)
            queryset = queryset.prefetch_related(
                models.Prefetch(
                    'budget_costs',
                    queryset=BudgetCosts.objects.filter(
                        status=PlanItemStatus.ACTIVE, **budget_costs_conditions,
                    ).select_related(
                        'internal_economic_class', 'functional_class', 'economic_class',
                    ),
                    to_attr='matched_budget_costs_prefetched',
                )
            )

            if has_article_filter:
                # Один .filter(**...) — один JOIN, одна и та же строка бюджета должна
                # подходить под все активные условия сразу (а не "функц.код в одной
                # строке, экон.код — в другой").
                plan_item_conditions = {
                    f'budget_costs__{field}': value
                    for field, value in budget_costs_conditions.items()
                }
                active_match = models.Q(
                    is_active=True, budget_costs__status=PlanItemStatus.ACTIVE,
                    **plan_item_conditions,
                )
                if archived_budgets is None:
                    queryset = queryset.filter(active_match).distinct()
                else:
                    archive_match = BudgetCosts.objects.filter(
                        plan_item_id=models.OuterRef('pk'),
                        pk__in=archived_budgets.values('pk'),
                        **budget_costs_conditions,
                    )
                    queryset = queryset.filter(
                        active_match | models.Exists(archive_match),
                    ).distinct()

            # Запрос фронтенда (правка 2026-11-17, CurrentStatus.md): фильтр "исполнитель
            # не определён" для реестра закупок — позиции, у которых в активной
            # PlanItemDetail не проставлен buyer. Отдельное отношение ('details', а не
            # 'budget_costs') — свой JOIN, distinct() нужен независимо от фильтров выше.
            buyer_unset = params.get('buyer_unset', None)
            if buyer_unset and buyer_unset.strip().lower() in ('true', '1'):
                queryset = queryset.filter(
                    details__status=PlanItemStatus.ACTIVE, details__buyer__isnull=True,
                ).distinct()

            # Запрос фронтенда (CurrentStatus.md, 2026-11-21): конкретный исполнитель —
            # select вместо чекбокса "не определён" (который остаётся через buyer_unset
            # выше). Тот же JOIN ('details'), что и у buyer_unset.
            #
            # 2026-11-24: оба параметра (buyer/department) раньше шли в .filter(...=value)
            # как есть — фронт иногда присылает не число (напр. "NaN", когда Select
            # временно без валидного значения), ORM лезет в int(value) на FK-лукапе и
            # падает НЕОБРАБОТАННЫМ 500 (см. CurrentStatus.md, разбор django_errors.log).
            # _parse_id трактует нечисловое значение как "фильтр не задан", а не как
            # ошибку — тот же эффект, что и при отсутствующем параметре.
            buyer_id = _parse_id(params.get('buyer', None))
            if buyer_id is not None:
                queryset = queryset.filter(
                    details__status=PlanItemStatus.ACTIVE, details__buyer_id=buyer_id,
                ).distinct()

            # Запрос фронтенда (CurrentStatus.md, 2026-11-21): подразделение, для которого
            # проводится закупка — позиция распределена на несколько подразделений через
            # PlanShare (одна или несколько активных BudgetCosts), должна находиться по
            # любому из них. Отдельный JOIN от фильтров по кодам ЭКР выше — свой distinct().
            department_id = _parse_id(params.get('department', None))
            if department_id is not None:
                queryset = queryset.filter(
                    budget_costs__status=PlanItemStatus.ACTIVE,
                    budget_costs__plan_shares__status=PlanItemStatus.ACTIVE,
                    budget_costs__plan_shares__department_id=department_id,
                ).distinct()

            beneficiary_ids = {
                int(value)
                for value in params.get('beneficiary_departments', '').split(',')
                if value.isascii() and value.isdecimal() and len(value) <= 19
                and 0 < int(value) <= 2**63 - 1
            }
            if beneficiary_ids:
                details = PlanItemDetail.objects.filter(plan_item_id=models.OuterRef('pk'))
                active_detail = details.filter(status=PlanItemStatus.ACTIVE).order_by('-pk')
                archived_detail = details.filter(status=PlanItemStatus.ARCHIVE).order_by('-pk')
                queryset = queryset.alias(
                    beneficiary_detail_id=models.Case(
                        models.When(is_active=True, then=models.Subquery(active_detail.values('pk')[:1])),
                        default=models.Subquery(archived_detail.values('pk')[:1]),
                    ),
                ).filter(models.Exists(PlanItemDetail.objects.filter(
                    pk=models.OuterRef('beneficiary_detail_id'),
                    beneficiary_departments__in=beneficiary_ids,
                )))

            # Запрос пользователя (2026-11-26): фильтр реестра закупок — позиции, у которых
            # в Сведения о финансировании ЕСТЬ хотя бы одна активная строка бюджета
            # (BudgetCosts), но НИ У ОДНОЙ из них не добавлено распределение по
            # подразделениям (PlanShare) — "Сведения о финансировании подразделений" внутри
            # карточки позиции пустые. `.filter(budget_costs__status=ACTIVE)` — позиция
            # ИМЕЕТ финансирование (иначе нет смысла говорить о "недобавленном"
            # распределении); отдельный `.exclude(...)` — а НИ У ОДНОЙ из её активных строк
            # бюджета нет активного PlanShare. `filter()` и `exclude()` — РАЗНЫЕ JOIN'ы
            # (стандартная семантика Django для цепочки filter+exclude по relation-полям),
            # поэтому это не "хотя бы одна строка без доли", а именно "НИ У ОДНОЙ строки нет
            # ни одной доли" — то, что нужно по смыслу запроса.
            plan_shares_unset = params.get('plan_shares_unset', None)
            if plan_shares_unset and plan_shares_unset.strip().lower() in ('true', '1'):
                queryset = queryset.filter(budget_costs__status=PlanItemStatus.ACTIVE).exclude(
                    budget_costs__plan_shares__status=PlanItemStatus.ACTIVE,
                ).distinct()

            return queryset

        if self.action == 'retrieve':
            return _with_archived_financing(PlanItem.objects.all(), _latest_archived_budgets())

        return with_default_budget_prefetch(queryset).all()

    def get_serializer_class(self):
        if self.action in ['create', 'update', 'partial_update']:
            return PlanItemSerializer

        if self.action == 'list':
            return PlanItemShortSerializer

        return PlanItemFullSerializer

    @extend_schema(responses=PlanItemChangeSerializer(many=True))
    @action(detail=True, methods=['get'], url_path='data-changes')
    def data_changes(self, request, pk=None):
        changes = self.get_object().data_changes.select_related('author')
        page = self.paginate_queryset(changes)
        if page is not None:
            return self.get_paginated_response(PlanItemChangeSerializer(page, many=True).data)
        return Response(PlanItemChangeSerializer(changes, many=True).data)

    @extend_schema(request=PlanItemCreateSerializer, responses={201: PlanItemSerializer})
    @action(detail=False, methods=['post'], url_path='create-with-financing')
    def create_with_financing(self, request):
        serializer = PlanItemCreateSerializer(data=request.data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        item = serializer.save()
        return Response(PlanItemSerializer(item).data, status=201)

    def paginate_queryset(self, queryset):
        """
        Бизнес-логика UI ГКСЭ: при каскадном выборе позиций внутри формы создания договора
        пагинация отключается параметром ?no_page=true.
        """
        if 'no_page' in self.request.query_params:
            return None
        return super().paginate_queryset(queryset)
