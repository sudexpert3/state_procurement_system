import django_filters
from django.core.exceptions import ValidationError as DjangoValidationError
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import extend_schema
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from core.choices import PlanItemStatus
from procurement.models import ArticleQuarterlyAllocation, DepartmentArticleLimit
from procurement.permissions import has_capability
from procurement.serializers import (
    DepartmentArticleLimitSerializer, ArticleAvailabilitySerializer, OverspendSummaryLineSerializer,
)
from procurement.services import department_limits as dl_service


class DepartmentArticleLimitFilter(django_filters.FilterSet):
    # Запрос пользователя (2026-11-27): «элемент» — 7-значный код-группа иерархии
    # InternalEconomicClassifier (пример: 1101008, 1100701), родитель 10-значного
    # internal_economic_class этой записи. Фильтруем напрямую по префиксу кода — без
    # денормализованного поля на модели, та же техника, что уже decoder_iec() использует
    # для резолва кода в реальную строку справочника (см. dl_service.get_element_map).
    element = django_filters.CharFilter(
        field_name='internal_economic_class__code', lookup_expr='startswith',
        label='Код элемента (7 знаков, например 1101008)',
    )
    # Запрос пользователя (2026-11-27): фильтр по кастомной категории (справочник
    # CustomCategory, не связан с естественной иерархией InternalEconomicClassifier —
    # произвольная группировка внутренних кодов, заданная финансистом).
    category = django_filters.NumberFilter(
        field_name='internal_economic_class__custom_categories', label='ID кастомной категории',
    )

    class Meta:
        model = DepartmentArticleLimit
        fields = ['status', 'functional_class', 'economic_class', 'internal_economic_class', 'department', 'year']


class DepartmentArticleLimitViewSet(viewsets.ModelViewSet):
    """Страница «Распределение лимитов» (решение пользователя 2026-11-23) — прямой CRUD,
    без согласования через ChangeRequest: доступ и так ограничен ролью (финансист/админ,
    см. get_permissions()). Перевод DRAFT -> ACTIVE — через action `activate`, не PATCH.

    Правка PATCH/PUT (решение пользователя 2026-11-26, задача «корректировка действующего
    лимита»):
    - DRAFT — редактируется целиком, как и раньше;
    - ACTIVE — любое поле редактируется напрямую, КРОМЕ суммы: смена `amount` (одна или
      вместе с другими полями) версионируется — старая запись архивируется, в ответе
      возвращается НОВАЯ ACTIVE-запись с другим `id` (см. update()/dl_service.edit_active_limit);
      чистая правка статьи/параграфа/подразделения/подстатьи/примечания без смены суммы
      правит запись НА МЕСТЕ, тот же `id`;
    - ARCHIVE — только `note`/`deactivated_at` (см. DepartmentArticleLimitSerializer.validate()).

    DELETE — разрешён на ЛЮБОМ статусе (решение пользователя 2026-11-26: финансист/админ
    могут удалять записи о лимитах) — доступ и так ограничен ролью на уровне всего viewset.

    GET  /department_article_limits/                     — список (фильтры ниже)
    POST /department_article_limits/                      — создать черновик
    PATCH/DELETE .../{id}/                                 — править/удалить запись
    POST .../{id}/activate/                                — DRAFT -> ACTIVE, архивирует
                                                              прежнюю версию этой же связки
    GET  .../article_availability/?functional_class=&economic_class=&year=&exclude=<id>
                                                            — для живого предупреждения в модалке
    GET  .../overspend_summary/?year=                     — для баннера перерасхода на странице
    """
    queryset = DepartmentArticleLimit.objects.all().select_related(
        'functional_class', 'economic_class', 'internal_economic_class', 'department',
    )
    serializer_class = DepartmentArticleLimitSerializer
    filter_backends = [DjangoFilterBackend]
    filterset_class = DepartmentArticleLimitFilter

    def get_permissions(self):
        # Исправлено (2026-11-28, баг найден фронтендом): чтение (list/retrieve/
        # article_availability/overspend_summary) должно быть AllowAny, как и у остальных
        # вьюсетов в однопользовательском режиме (см. ContractViewSet.get_permissions(),
        # CustomCategoryViewSet.get_permissions()) — раньше capability требовалась на ВСЕ
        # действия, из-за чего страница «Распределение лимитов» получала 401 на простом GET.
        if self.action in ('create', 'update', 'partial_update', 'destroy', 'activate'):
            return [has_capability('department_limits')()]
        return [AllowAny()]

    def list(self, request, *args, **kwargs):
        """Переопределён, чтобы считать `plan_amount`/`paid_amount` ОДНИМ проходом на всю
        страницу выдачи, а не отдельным запросом на каждую строку (см. docstring
        DepartmentArticleLimitSerializer.get_plan_amount/get_paid_amount)."""
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        objects = page if page is not None else queryset
        keys = {(o.internal_economic_class_id, o.department_id, o.year) for o in objects}

        plan_keys = {
            (o.internal_economic_class_id, o.department_id, o.year,
             o.functional_class_id, o.economic_class_id)
            for o in objects
        }
        plan_amount_map = {
            key: dl_service.compute_reserved_by_plan_share(*key) for key in plan_keys
        }
        paid_amount_map = {key: dl_service.compute_paid_actual_by_department(*key) for key in keys}
        element_map = dl_service.get_element_map({o.internal_economic_class_id for o in objects})
        context = self.get_serializer_context()
        context['plan_amount_map'] = plan_amount_map
        context['paid_amount_map'] = paid_amount_map
        context['element_map'] = element_map

        serializer = self.get_serializer(objects, many=True, context=context)
        if page is not None:
            return self.get_paginated_response(serializer.data)
        return Response(serializer.data)

    def update(self, request, *args, **kwargs):
        """DRAFT — обычная правка сериализатором. ACTIVE — делегируется
        `dl_service.edit_active_limit()` (решение пользователя 2026-11-26): если сумма не
        меняется, правит запись НА МЕСТЕ (включая статью/параграф/подразделение/подстатью —
        исправление ошибочно выбранного поля); если сумма меняется (одна или вместе с
        другими полями) — архивирует старую запись и возвращает НОВУЮ ACTIVE-запись (другой
        `id`!) — версия лимита со старой суммой остаётся в истории. ARCHIVE — как и раньше,
        только `note`/`deactivated_at` (отклоняется сериализатором)."""
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)

        if instance.status == PlanItemStatus.ACTIVE:
            try:
                result = dl_service.edit_active_limit(instance, serializer.validated_data)
            except DjangoValidationError as exc:
                return Response({'detail': _error_message(exc)}, status=status.HTTP_400_BAD_REQUEST)
            return Response(self.get_serializer(result).data)

        self.perform_update(serializer)
        return Response(serializer.data)

    @extend_schema(request=None, responses=DepartmentArticleLimitSerializer)
    @action(detail=True, methods=['post'])
    def activate(self, request, pk=None):
        instance = self.get_object()
        try:
            dl_service.activate_limit(instance)
        except DjangoValidationError as exc:
            return Response({'detail': _error_message(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(DepartmentArticleLimitSerializer(instance).data)

    @extend_schema(responses=ArticleAvailabilitySerializer)
    @action(detail=False, methods=['get'])
    def article_availability(self, request):
        """Для живого предупреждения в модалке создания/редактирования — не блокирует,
        только отдаёт цифры (перерасход разрешён, решение пользователя 2026-11-23)."""
        functional_class = int(request.query_params['functional_class'])
        economic_class = int(request.query_params['economic_class'])
        year = int(request.query_params['year'])
        exclude_id = request.query_params.get('exclude')

        available_limit = dl_service.compute_available_statya_limit(functional_class, economic_class, year)
        allocated_total = dl_service.compute_allocated_statya_total(
            functional_class, economic_class, year,
            exclude_id=int(exclude_id) if exclude_id else None,
        )
        return Response(ArticleAvailabilitySerializer({
            'functional_class': functional_class, 'economic_class': economic_class, 'year': year,
            'available_limit': available_limit, 'allocated_total': allocated_total,
            'remaining': available_limit - allocated_total,
        }).data)

    @extend_schema(responses=OverspendSummaryLineSerializer(many=True))
    @action(detail=False, methods=['get'])
    def overspend_summary(self, request):
        """Баннер «по такой-то статье — перебор» на странице «Распределение лимитов»."""
        year = int(request.query_params['year'])

        articles = ArticleQuarterlyAllocation.objects.filter(
            year=year, status=PlanItemStatus.ACTIVE,
        ).order_by().values('functional_class_id', 'economic_class_id').distinct()

        lines = []
        for a in articles:
            functional_class_id, economic_class_id = a['functional_class_id'], a['economic_class_id']
            available_limit = dl_service.compute_available_statya_limit(functional_class_id, economic_class_id, year)
            allocated_total = dl_service.compute_allocated_statya_total(functional_class_id, economic_class_id, year)
            overspend_amount = allocated_total - available_limit
            if overspend_amount <= 0:
                continue
            sample = ArticleQuarterlyAllocation.objects.filter(
                functional_class_id=functional_class_id, economic_class_id=economic_class_id,
                year=year, status=PlanItemStatus.ACTIVE,
            ).select_related('functional_class', 'economic_class').first()
            lines.append({
                'functional_class': functional_class_id,
                'functional_code': sample.functional_class.code_api if sample else None,
                'economic_class': economic_class_id,
                'economic_code': sample.economic_class.code_api if sample else None,
                'year': year,
                'available_limit': available_limit,
                'allocated_total': allocated_total,
                'overspend_amount': overspend_amount,
            })
        return Response(OverspendSummaryLineSerializer(lines, many=True).data)


def _error_message(exc):
    if isinstance(exc, DjangoValidationError):
        return exc.messages[0] if exc.messages else str(exc)
    return str(exc)
