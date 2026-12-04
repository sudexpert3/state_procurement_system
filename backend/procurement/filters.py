# -*- coding: utf-8 -*-
"""Общие FilterSet-примитивы, переиспользуемые несколькими ViewSet'ами.

Единый механизм для "комбинированных" фильтров по многозначному отношению
(добавлено 2026-11-27 по запросу пользователя — "механизм фильтрации должен
быть единым по всему приложению"): когда FilterSet декларирует НЕСКОЛЬКО
django_filters.Filter с field_name, указывающим на поля ОДНОЙ И ТОЙ ЖЕ
связанной модели через reverse FK/M2M (например статья ЭКР, параграф и
внутренний код ЭКР — все три через цепочку Contract -> items -> plan_share ->
budget_cost), стандартный FilterSet.filter_queryset() применяет каждый фильтр
ОТДЕЛЬНЫМ .filter() — а значит каждое условие открывает СВОЙ JOIN, и два
условия могут совпасть у ДВУХ РАЗНЫХ строк связанной модели, а не у одной и
той же. На реальных данных это давало "договор подходит под фильтр по статье
И по параграфу", даже если строка с нужной статьёй и строка с нужным
параграфом — это две разные позиции спецификации одного договора (разбор —
CurrentStatus.md, 2026-11-27).

Тот же принцип уже применялся вручную в PlanItemViewSet.get_queryset()
("Реестр закупок", правка 2026-11-17): один `.filter(**dict)` — один JOIN,
одна и та же строка бюджета должна подходить под все активные условия сразу.
Здесь он оформлен как переиспользуемый примитив для FilterSet-классов, чтобы
новые фильтры на reverse-отношения не повторяли старый (ошибочный) способ."""
from django.db.models import QuerySet
from django_filters.constants import EMPTY_VALUES


class CombinedRelationFilterSetMixin:
    """Миксин для django_filters.FilterSet.

    Поля, перечисленные в `combined_relation_fields` (имена django_filters.Filter,
    не имена колонок БД), применяются ОДНИМ `.filter(**kwargs)` — требуя, чтобы
    все заданные условия выполнялись на ОДНОЙ связанной строке. Остальные поля
    (не входящие в список) фильтруются как обычно, тем же способом, что и
    стандартный FilterSet.filter_queryset() (см. django_filters.FilterSet).

    `combined_relation_extra_kwargs` — фиксированные условия (например статус
    ACTIVE), добавляемые к ТОМУ ЖЕ `.filter(**kwargs)` вызову, когда сработал
    хотя бы один из combined_relation_fields (правка 2026-11-27, второй баг той
    же природы: `ContractFilter.economic_class` не проверял статус связанной
    `PlanShare`/`BudgetCosts`, и в сумму "Договоров" попадала строка, чья
    BudgetCosts уже в ARCHIVE — заменена более новой версией при пересчёте
    лимитов. `general_money_report.py`/`PlanItemViewSet` везде фильтруют такие
    цепочки по status=ACTIVE — это делает то же самое, но ОДНИМ JOIN'ом вместе
    с остальными combined-условиями, а не отдельным). Не применяется, если ни
    один из combined_relation_fields не задан — иначе список без этих фильтров
    тоже случайно сузился бы до ACTIVE-only."""
    combined_relation_fields: tuple = ()
    combined_relation_extra_kwargs: dict = {}

    def filter_queryset(self, queryset: QuerySet) -> QuerySet:
        data = self.form.cleaned_data
        combined_kwargs = {}
        for name in self.combined_relation_fields:
            value = data.get(name)
            if value in EMPTY_VALUES:
                continue
            filter_ = self.filters[name]
            lookup = filter_.field_name if filter_.lookup_expr == 'exact' \
                else f'{filter_.field_name}__{filter_.lookup_expr}'
            combined_kwargs[lookup] = value

        if combined_kwargs:
            queryset = self.apply_combined_relation_filters(queryset, combined_kwargs)

        for name, value in data.items():
            if name in self.combined_relation_fields:
                continue
            queryset = self.filters[name].filter(queryset, value)
            assert isinstance(queryset, QuerySet), (
                f"Expected '{type(self).__name__}.{name}' to return a QuerySet, "
                f"but got a {type(queryset).__name__} instead."
            )
        return queryset

    def apply_combined_relation_filters(self, queryset, conditions):
        return queryset.filter(
            **conditions, **self.combined_relation_extra_kwargs,
        ).distinct()
