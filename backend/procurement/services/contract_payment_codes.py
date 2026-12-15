from collections import defaultdict
from decimal import Decimal

from core.choices import PlanItemStatus
from procurement.models import BudgetCosts, ContractItem, ContractQuarterlyFinance


def contract_funding_code_pairs(contract, year):
    specification = list(ContractItem.objects.filter(
        contract_id=contract.pk, year=year,
    ).order_by().values_list(
        'plan_share__budget_cost__economic_class_id',
        'plan_share__budget_cost__internal_economic_class_id',
    ).distinct())
    if specification:
        return {pair for pair in specification if any(pair)}
    if not contract.plan_item_id:
        return set()
    funding = BudgetCosts.objects.filter(
        plan_item_id=contract.plan_item_id, year=year, status=PlanItemStatus.ACTIVE,
    ).order_by().values_list('economic_class_id', 'internal_economic_class_id').distinct()
    return {pair for pair in funding if any(pair)}


def matching_payment_codes(pairs, economic, internal):
    return {
        pair for pair in pairs
        if (economic is None or pair[0] == economic)
        and (internal is None or pair[1] == internal)
    }


def contract_quarter_actual_by_codes(contract, year):
    pairs = contract_funding_code_pairs(contract, year)
    plans = ContractQuarterlyFinance.objects.filter(contract=contract, year=year).values_list(
        'economic_class_id', 'internal_economic_class_id',
        'contract_item__plan_share__budget_cost__economic_class_id',
        'contract_item__plan_share__budget_cost__internal_economic_class_id',
    )
    for economic, internal, item_economic, item_internal in plans:
        pair = (economic, internal) if economic or internal else (item_economic, item_internal)
        if any(pair):
            pairs.add(pair)
    payments = list(contract.treasury_payments.filter(payment_year=year).values_list(
        'quarter', 'economic_class_id', 'internal_economic_class_id', 'amount', 'kind__is_refund',
    ))
    pairs.update((economic, internal) for _, economic, internal, _, _ in payments
                 if economic is not None and internal is not None)
    totals = defaultdict(Decimal)
    for quarter, economic, internal, amount, is_refund in payments:
        matches = matching_payment_codes(pairs, economic, internal)
        pair = next(iter(matches)) if len(matches) == 1 else (None, None)
        totals[quarter, *pair] += -amount if is_refund else amount
    return totals
