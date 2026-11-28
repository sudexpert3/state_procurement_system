# -*- coding: utf-8 -*-
"""Общая точка сопоставления `TreasuryPayment` со статьёй/параграфом ЭКР (functional_class +
economic_class) — вынесено из `general_money_report.py` (2026-11-27, запрос пользователя:
тот же способ сопоставления понадобился и фильтру на странице «Платежи» — до этой правки
фильтр там матчил ТОЛЬКО по прямым полям платежа и терял почти все платежи по договорам, см.
CurrentStatus.md, разбор "Фактическая оплата" 1 10 03 99: 1 105 349.34 на "Общие деньги" против
10 088.87 на "Платежах").

Экономический/функциональный код на самой `TreasuryPayment` почти никогда не заполнен у
платежей, привязанных к договору (`contract_id`) — проверено на реальных данных, заполнен
только у "свободных" платёжек. Сопоставление договорных платежей идёт через
`internal_economic_class` (внутренний код ГКСЭ, почти всегда заполнен) — связь с официальной
статьёй/параграфом устанавливается через `BudgetCosts` этой же статьи/параграфа/года. Для
"свободных" платёжек (без договора), у которых `economic_class`/`functional_class` заполнены
напрямую, добавляем прямое сопоставление через OR."""
from django.db.models import Q

from core.choices import PlanItemStatus
from procurement.models import BudgetCosts


def build_article_payment_filter(year, economic_class_id=None, functional_class_id=None):
    """Q-объект для `TreasuryPayment.objects.filter(...)`, отбирающий платежи, относящиеся к
    статье/параграфу ЭКР за `year`. `economic_class_id`/`functional_class_id` можно не
    задавать по отдельности (фильтрация по незаданной составляющей не сужает выборку) — если
    не задано ни одно из двух, возвращает `Q()` (без ограничения)."""
    if economic_class_id is None and functional_class_id is None:
        return Q()

    budget_costs_conditions = {
        'year': year, 'status': PlanItemStatus.ACTIVE, 'internal_economic_class__isnull': False,
    }
    direct_conditions = {}
    if economic_class_id is not None:
        budget_costs_conditions['economic_class_id'] = economic_class_id
        direct_conditions['economic_class_id'] = economic_class_id
    if functional_class_id is not None:
        budget_costs_conditions['functional_class_id'] = functional_class_id
        direct_conditions['functional_class_id'] = functional_class_id

    internal_ids = BudgetCosts.objects.filter(**budget_costs_conditions).values_list(
        'internal_economic_class_id', flat=True,
    ).distinct()

    return Q(internal_economic_class_id__in=list(internal_ids)) | Q(**direct_conditions)
