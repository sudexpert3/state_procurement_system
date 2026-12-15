from collections import defaultdict
from decimal import Decimal

from procurement.models import ContractQuarterlyFinance


def preserve_quarterly_finance(contract, item_ids):
    """Сохраняет квартальные суммы до удаления или переклассификации строк договора."""
    records = list(contract.quarterly_finances.select_for_update(of=('self',)).select_related(
        'contract_item__plan_share__budget_cost',
    ).exclude(contract_item_id=None))
    if not any(row.contract_item_id in item_ids for row in records):
        return

    planned_by_code = defaultdict(Decimal)
    detached = defaultdict(list)
    for row in records:
        budget = row.contract_item.plan_share.budget_cost
        key = (row.year, row.quarter, budget.economic_class_id, budget.internal_economic_class_id)
        planned_by_code[key] += row.planned_cost
        if row.contract_item_id in item_ids:
            detached[key].append(row)

    for (year, quarter, economic, internal), rows in detached.items():
        existing = ContractQuarterlyFinance.objects.select_for_update().filter(
            contract=contract, year=year, quarter=quarter, contract_item=None,
            economic_class_id=economic, internal_economic_class_id=internal,
        ).first()
        actual = sum(row.actual_cost for row in rows)
        if economic or internal:
            # Ручная сумма по кодам заменяет исходный план всей группы, если уже сохранена.
            if existing is None:
                ContractQuarterlyFinance.objects.create(
                    contract=contract, year=year, quarter=quarter,
                    economic_class_id=economic, internal_economic_class_id=internal,
                    planned_cost=planned_by_code[year, quarter, economic, internal],
                    actual_cost=actual,
                )
            else:
                ContractQuarterlyFinance.objects.filter(pk=existing.pk).update(
                    actual_cost=existing.actual_cost + actual,
                )
        else:
            planned = sum(row.planned_cost for row in rows)
            if existing is None:
                ContractQuarterlyFinance.objects.bulk_create([
                    ContractQuarterlyFinance(
                        contract=contract, year=year, quarter=quarter,
                        planned_cost=planned, actual_cost=actual,
                    ),
                ])
            else:
                ContractQuarterlyFinance.objects.filter(pk=existing.pk).update(
                    planned_cost=existing.planned_cost + planned,
                )
        ContractQuarterlyFinance.objects.filter(pk__in=[row.pk for row in rows]).delete()
