# -*- coding: utf-8 -*-
"""
Отчёт «Общие деньги» (первый из серии отчётов — решение пользователя 2026-11-03,
дальнейшие отчёты добавляются отдельными модулями/эндпоинтами с тем же подходом:
статья = (functional_class, economic_class) — та же гранулярность, что у
ArticleQuarterlyAllocation, единственный источник "планового назначения" (Минфин видит
только укрупнённую статью, не разбивку по подразделениям/позициям плана).

Столбцы и формулы (ровно как сформулировал пользователь 2026-11-03, плюс один столбец,
добавленный тем же сообщением):

  planned_annual            — плановое назначение на год по статье: сумма
                               ArticleQuarterlyAllocation.amount по кварталам.
  prior_years_obligations   — принятые обязательства прошлых лет: сумма ДВУХ разных (не
                               пересекающихся) сценариев многолетнего финансирования, см.
                               multi_year_reservation.py: (1) `compute_reserved_amount_by_article`
                               — многолетний договор, заключённый до report year, под строкой
                               БЮДЖЕТА ДРУГОГО года (своей строки report year для той позиции
                               ещё не было на момент заключения); (2) добавлено 2026-11-21 по
                               запросу пользователя, `compute_prior_years_budget_costs_by_article`
                               — позиция, опубликованная в ПРЕДЫДУЩЕМ годовом плане, но у
                               которой уже есть собственная строка `BudgetCosts` ИМЕННО report
                               year (многолетнее финансирование разнесено по годам отдельными
                               строками бюджета) — такая позиция никогда не попадёт в план
                               report year (закупка состоялась раньше), поэтому её сумма за
                               report year иначе выпала бы из отчёта незамеченной.
  available_limit           — добавлено 2026-11-21 по запросу пользователя. Доступные лимиты:
                               planned_annual - prior_years_obligations (сколько из годового
                               назначения статьи реально свободно распределять, без учёта уже
                               обязанного многолетними договорами/позициями прошлых планов).
                               Отличается от `unassigned_limit` ниже — та дополнительно
                               вычитает `allocated_limit` (то, что финансист уже довёл по
                               подстатьям), а эта — нет.
  allocated_limit           — доведённые лимиты: сумма ACTIVE записей DepartmentArticleLimit
                               этой статьи/параграфа/года (держатель+подстатья — см.
                               services/department_limits.py) — то, что финансист уже
                               распределил по держателям лимита. До 2026-11-23 считалось по
                               промежуточному уровню "подстатья целиком, department IS NULL" —
                               этот уровень убран (0 записей в проде на момент переделки),
                               теперь источник — сами записи держателей.
  unassigned_limit          — нераспределённые лимиты: planned_annual - prior_years_obligations
                               - allocated_limit (деньги статьи, которые Минфин выделил, но
                               финансист ещё не довёл НИ ПО ОДНОЙ подстатье).
  entered_into_plan         — внесено в ГПЗ, ВСЕГО (публикуемая + непубликуемая часть): сумма
                               BudgetCosts.cost этой статьи/года, без фильтра по is_public.
  entered_into_plan_public/
  entered_into_plan_non_public — то же самое, но раздельно по PlanItem.is_public (добавлено
                               2026-11-27 по запросу пользователя — "Публикуемые пункты ГПЗ"/
                               "Непубликуемые пункты" рядом с общей суммой). В сумме равны
                               entered_into_plan (если у BudgetCosts.plan_item нет NULL-строк
                               этой статьи/года — на практике их не бывает, т.к. plan_item
                               заполняется при создании строки бюджета).
  contracts_sum             — "Сумма договоров" (добавлено 2026-11-27 по запросу пользователя):
                               ЭТО СТАРАЯ формула committed_obligations — сумма ContractItem.
                               contract_cost, где и ContractItem.year, и его budget_cost.year
                               равны report year (обязательства "родные" для этого года, не
                               те, что уже посчитаны в prior_years_obligations). Вынесена в
                               отдельный столбец, т.к. committed_obligations ниже теперь шире.
  committed_obligations     — принято обязательств (текущего года) — ПЕРЕОПРЕДЕЛЕНО 2026-11-27
                               по запросу пользователя: это уже не только договоры, а сумма ТРЁХ
                               механизмов, которыми деньги статьи считаются "принятыми":
                               contracts_sum (выше) + свободные платежи статьи (TreasuryPayment
                               с contract IS NULL, см. _free_payments_sum()) + суммы позиций
                               плана БЕЗ единого договора (ни по одной их строке бюджета, любая
                               статья/год — см. _no_contract_items_sum()), у которых есть
                               финансирование по этой статье/году. Деньги считаются "принятыми"
                               независимо от конкретного механизма (договор, разовый платёж,
                               либо просто выделенный, но пока не реализованный через договор
                               бюджет).
  no_contract_items_sum     — "Нет реализации ГПЗ" (добавлено 2026-11-27 по запросу
                               пользователя, для наглядности — тот же третий компонент формулы
                               committed_obligations выше, показанный отдельным столбцом): сумма
                               BudgetCosts.cost этой статьи/года у позиций плана (PlanItem), у
                               которых НЕТ ни одного ContractItem ни по одной их строке бюджета
                               (любая статья/год этой же позиции) — позиция профинансирована, но
                               договор по ней пока не заключён никакой.
  paid_actual               — фактическая оплата: сумма TreasuryPayment нетто (с учётом
                               KindOfPayment.is_refund) за report year, сопоставленная со
                               статьёй — см. _paid_actual().
  unallocated_limit         — остаток незапланированных средств: allocated_limit -
                               entered_into_plan (доведено подразделениям, но ещё не привязано
                               ни к одной конкретной позиции плана).
  remainder_unobligated     — остаток от принятых обязательств: planned_annual -
                               committed_obligations - prior_years_obligations (с учётом нового,
                               более широкого committed_obligations — см. выше).
  remainder_with_actual     — остаток с учётом фактических расходов: planned_annual -
                               paid_actual (добавлено пользователем 2026-11-03).
  is_calibrated             — распределение по держателям проведено хоть раз (решение по
                               запросу фронтенда 2026-11-20, CurrentStatus.md): существует
                               хотя бы одна ACTIVE запись DepartmentArticleLimit этой статьи/
                               параграфа/года — НЕ то же самое, что allocated_limit != 0
                               (легитимный случай: распределили, но вся сумма ушла в ноль по
                               каким-то держателям) — фронту раньше приходилось угадывать это
                               по allocated_limit == 0, что ломалось бы именно на таком
                               легитимном нуле.

Строки сортируются перед возвратом по числовым сегментам `economic_code` (см.
`_economic_code_sort_key()`) — без этого порядок строк из БД не гарантирован (см. комментарий
про отключённый `order_by()` в `compute_general_money_report()`), и фронту приходилось
пересортировывать список на клиенте, чтобы сгруппировать строки по статье для подытогов
(запрос фронтенда 2026-11-20)."""
from decimal import Decimal

from django.db.models import Sum

from core.choices import PlanItemStatus
from procurement.models import (
    ArticleQuarterlyAllocation, BudgetCosts, ContractItem, DepartmentArticleLimit,
    InternalEconomicClassifier, TreasuryPayment,
)
from procurement.services.multi_year_reservation import (
    compute_prior_years_budget_costs_by_article, compute_reserved_amount_by_article,
)
from procurement.services.payment_matching import build_article_payment_filter


def compute_general_money_report(year):
    """Возвращает ПЛОСКИЙ список строк — одна строка на статью (functional_class+
    economic_class), без разбивки по подразделениям (это org-wide отчёт; разбивка по
    держателям лимита — отдельный уже существующий отчёт, см. budget_execution_report.py,
    Этап 4.4)."""
    # .order_by() явно сбрасывает дефолтную сортировку модели (['year', 'quarter']) — иначе
    # 'quarter' (не входящий в values()) просачивается в ORDER BY и ломает схлопывание DISTINCT
    # по (functional_class, economic_class), давая по строке на КАЖДЫЙ квартал вместо одной.
    articles = ArticleQuarterlyAllocation.objects.filter(
        year=year, status=PlanItemStatus.ACTIVE,
    ).order_by().values('functional_class_id', 'economic_class_id').distinct()

    rows = [_compute_row(a['functional_class_id'], a['economic_class_id'], year) for a in articles]
    rows.sort(key=lambda r: _economic_code_sort_key(r['economic_code']))
    return rows


def _economic_code_sort_key(code):
    """Сортировка по сегментам кода как по числам, не по строке целиком (`"1 10"` должен
    идти раньше `"1 2"`, хотя лексикографически строка `"1 10"` меньше `"1 2"` по случайности
    совпадения первого символа второго сегмента — см. docstring модуля). Каждый числовой
    сегмент дополняется нулями слева до фиксированной ширины, чтобы сравнение оставалось
    обычным строковым (без смешения `int`/`str` в одном ключе сортировки, которое упало бы
    с `TypeError` на нечисловых сегментах, если они когда-нибудь появятся)."""
    if not code:
        return ''
    return ' '.join(part.zfill(6) if part.isdigit() else part for part in str(code).split())


def _compute_row(functional_class_id, economic_class_id, year, *, internal_ids=None):
    allocation_qs = ArticleQuarterlyAllocation.objects.filter(
        functional_class_id=functional_class_id, economic_class_id=economic_class_id,
        year=year, status=PlanItemStatus.ACTIVE,
    )
    sample = allocation_qs.select_related('functional_class', 'economic_class').first()
    planned_annual = allocation_qs.aggregate(s=Sum('amount'))['s'] or Decimal('0')

    if internal_ids is not None:
        planned_annual = Decimal('0')

    prior_years_obligations = (
        compute_reserved_amount_by_article(functional_class_id, economic_class_id, year, internal_ids=internal_ids)
        + compute_prior_years_budget_costs_by_article(functional_class_id, economic_class_id, year, internal_ids=internal_ids)
    )

    department_limits = DepartmentArticleLimit.objects.filter(
        functional_class_id=functional_class_id, economic_class_id=economic_class_id,
        year=year, status=PlanItemStatus.ACTIVE,
    )
    if internal_ids is not None:
        department_limits = department_limits.filter(internal_economic_class_id__in=internal_ids)
    allocated_limit = department_limits.aggregate(s=Sum('amount'))['s'] or Decimal('0')
    is_calibrated = department_limits.exists()

    entered_into_plan_qs = BudgetCosts.objects.filter(
        functional_class_id=functional_class_id, economic_class_id=economic_class_id,
        year=year, status=PlanItemStatus.ACTIVE,
    )
    if internal_ids is not None:
        entered_into_plan_qs = entered_into_plan_qs.filter(
            internal_economic_class_id__in=internal_ids,
        )
    entered_into_plan = entered_into_plan_qs.aggregate(s=Sum('cost'))['s'] or Decimal('0')
    entered_into_plan_public = entered_into_plan_qs.filter(
        plan_item__is_public=True,
    ).aggregate(s=Sum('cost'))['s'] or Decimal('0')
    entered_into_plan_non_public = entered_into_plan_qs.filter(
        plan_item__is_public=False,
    ).aggregate(s=Sum('cost'))['s'] or Decimal('0')

    contract_items = ContractItem.objects.filter(
        year=year,
        plan_share__status=PlanItemStatus.ACTIVE,
        plan_share__budget_cost__status=PlanItemStatus.ACTIVE,
        plan_share__budget_cost__functional_class_id=functional_class_id,
        plan_share__budget_cost__economic_class_id=economic_class_id,
        plan_share__budget_cost__year=year,
    )
    if internal_ids is not None:
        contract_items = contract_items.filter(
            plan_share__budget_cost__internal_economic_class_id__in=internal_ids,
        )
    contracts_sum = contract_items.aggregate(s=Sum('contract_cost'))['s'] or Decimal('0')

    free_payments_sum = _free_payments_sum(functional_class_id, economic_class_id, year, internal_ids=internal_ids)
    no_contract_items_sum = _no_contract_items_sum(functional_class_id, economic_class_id, year, internal_ids=internal_ids)
    committed_obligations = contracts_sum + free_payments_sum + no_contract_items_sum

    paid_actual = _paid_actual(functional_class_id, economic_class_id, year, internal_ids=internal_ids)

    return {
        'functional_class_id': functional_class_id,
        'economic_class_id': economic_class_id,
        'functional_code': sample.functional_class.code_api if sample else None,
        # Добавлено 2026-11-21 по запросу пользователя: один и тот же economic_code может
        # встречаться НЕСКОЛЬКИМИ строками отчёта с разными суммами, если финансирование
        # идёт по разным параграфам (functional_class) — без текста параграфа фронт не может
        # показать, "какая 2.40.01.00 к чему относится" (слова пользователя). economic_code/
        # economic_description такой неоднозначности не имеют (unique на ExternalEconomicCode).
        'functional_description': sample.functional_class.description if sample else None,
        'economic_code': sample.economic_class.code_api if sample else None,
        'economic_description': sample.economic_class.description if sample else None,
        'year': year,
        'planned_annual': planned_annual,
        'prior_years_obligations': prior_years_obligations,
        'available_limit': planned_annual - prior_years_obligations,
        'allocated_limit': allocated_limit,
        'is_calibrated': is_calibrated,
        'unassigned_limit': planned_annual - prior_years_obligations - allocated_limit,
        'entered_into_plan': entered_into_plan,
        'entered_into_plan_public': entered_into_plan_public,
        'entered_into_plan_non_public': entered_into_plan_non_public,
        'contracts_sum': contracts_sum,
        'no_contract_items_sum': no_contract_items_sum,
        'committed_obligations': committed_obligations,
        'paid_actual': paid_actual,
        'unallocated_limit': allocated_limit - entered_into_plan,
        'remainder_unobligated': planned_annual - committed_obligations - prior_years_obligations,
        'remainder_with_actual': planned_annual - paid_actual,
    }


def _paid_actual(functional_class_id, economic_class_id, year, *, internal_ids=None):
    """Фактическая оплата по статье за год, нетто с учётом KindOfPayment.is_refund.

    Сопоставление платежа со статьёй — через общую `build_article_payment_filter()`
    (`services/payment_matching.py`, вынесена туда 2026-11-27 — тот же способ сопоставления
    понадобился фильтру "Платежи" по статье/параграфу, см. CurrentStatus.md)."""
    qs = TreasuryPayment.objects.filter(payment_year=year).filter(
        build_article_payment_filter(year, economic_class_id, functional_class_id)
    )

    if internal_ids is not None:
        qs = qs.filter(internal_economic_class_id__in=internal_ids)
    paid = qs.filter(kind__is_refund=False).aggregate(s=Sum('amount'))['s'] or Decimal('0')
    refunded = qs.filter(kind__is_refund=True).aggregate(s=Sum('amount'))['s'] or Decimal('0')
    return paid - refunded


def _free_payments_sum(functional_class_id, economic_class_id, year, *, internal_ids=None):
    """Свободные платежи статьи (TreasuryPayment.contract IS NULL) — компонент новой формулы
    committed_obligations (2026-11-27, запрос пользователя: "свободные платежи по статье
    (административные процедуры + разовые платежи + иные, которые имеют тип - свободный
    платёж)" — уточнено с пользователем: ВСЕ свободные платёжки статьи, независимо от
    конкретного KindOfPayment, не только эти два вида). Нетто с учётом is_refund, тем же
    способом, что _paid_actual() — просто дополнительно ограничено contract__isnull=True,
    чтобы не задваивать с contracts_sum/paid_actual (там учитываются и договорные платежи)."""
    qs = TreasuryPayment.objects.filter(payment_year=year, contract__isnull=True).filter(
        build_article_payment_filter(year, economic_class_id, functional_class_id)
    )
    if internal_ids is not None:
        qs = qs.filter(internal_economic_class_id__in=internal_ids)
    paid = qs.filter(kind__is_refund=False).aggregate(s=Sum('amount'))['s'] or Decimal('0')
    refunded = qs.filter(kind__is_refund=True).aggregate(s=Sum('amount'))['s'] or Decimal('0')
    return paid - refunded


def _no_contract_items_sum(functional_class_id, economic_class_id, year, *, internal_ids=None):
    """Сумма BudgetCosts.cost этой статьи/года у позиций плана, по которым НЕ заключено ни
    одного договора — компонент committed_obligations И отдельный столбец "Нет реализации
    ГПЗ" (2026-11-27, запрос пользователя — одно и то же число, показанное дважды). "Не
    заключено договора" — на уровне ВСЕЙ позиции плана (PlanItem), а не её конкретной строки
    бюджета: если у позиции есть договор хотя бы по ОДНОЙ из её строк бюджета (любая статья/
    год), позиция считается реализованной целиком — тот же принцип, что уже используется в
    PlanItemViewSet.get_queryset() (has_contracts/contracts_count, views/planItem.py)."""
    plan_items_with_contract = ContractItem.objects.filter(
        plan_share__status=PlanItemStatus.ACTIVE,
        plan_share__budget_cost__status=PlanItemStatus.ACTIVE,
    ).values('plan_share__budget_cost__plan_item_id')

    qs = BudgetCosts.objects.filter(
        functional_class_id=functional_class_id, economic_class_id=economic_class_id,
        year=year, status=PlanItemStatus.ACTIVE,
    ).exclude(
        plan_item_id__in=plan_items_with_contract,
    )
    if internal_ids is not None:
        qs = qs.filter(internal_economic_class_id__in=internal_ids)
    return qs.aggregate(s=Sum('cost'))['s'] or Decimal('0')


def compute_article_detail(year, economic_class_id, functional_class_id):
    total = _compute_row(functional_class_id, economic_class_id, year)
    classifiers = list(InternalEconomicClassifier.objects.values_list('id', 'code', 'name'))
    elements = {code: name for _, code, name in classifiers if len(code) == 7}
    groups = {}
    for pk, code, _ in classifiers:
        element = code[:7]
        if element in elements:
            groups.setdefault(element, []).append(pk)

    rows = []
    money_keys = [key for key, value in total.items() if isinstance(value, Decimal)]
    for code, ids in sorted(groups.items()):
        row = _compute_row(
            functional_class_id, economic_class_id, year, internal_ids=ids,
        )
        if any(row[key] for key in money_keys):
            rows.append({**row, 'element_code': code, 'element_name': elements[code]})

    remainder = {
        key: total[key] - sum(row[key] for row in rows)
        for key in money_keys
    }
    if any(remainder.values()):
        rows.append({
            **total, **remainder,
            'element_code': None, 'element_name': 'Без элемента',
        })
    return {'total': total, 'rows': rows}
