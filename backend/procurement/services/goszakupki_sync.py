# -*- coding: utf-8 -*-
"""
Общая логика синхронизации PlanItem/PlanItemDetail/BudgetCosts из данных API goszakupki.by.

Вынесена из views/get_data_from_goszakupki.py (get_purchases_items), где раньше была
только "вживую" (HTTP-вью, читающая тестовый api_data.json). Формат `result_data` —
список объектов позиций плана вида {id, purchases_id, num, title, ..., budget_costs: [...]},
как отдаёт /purchase/view-item/{id} на goszakupki.by (см. export_goszakupki_plan.py).

Используется:
  - views/get_data_from_goszakupki.py::get_purchases_items — HTTP-эндпоинт (тестовые данные);
  - management/commands/sync_goszakupki_from_file.py — офлайн-синхронизация из выгруженного
    файла, когда прямого доступа к api.goszakupki.by нет (см. export_goszakupki_plan.py).
"""
import logging

from django.db import transaction
from rest_framework.exceptions import ValidationError

from core.choices import PlanItemStatus
from procurement.models import PlanItem, PlanItemDetail, BudgetCosts
from procurement.serializers import PlanItemDetailImportSerializer, BudgetCostsImportSerializer
from procurement.services.plan_item_changes import apply_portal_update

logger = logging.getLogger('goszakupki')


def fetch_purchase_items_from_api(purchase_id, limit=None):
    """Получает список позиций плана с goszakupki.by и детали каждой (включая budget_costs) —
    тот же формат result_data, что принимает sync_plan_items_from_data(). Пагинация и порядок
    вызовов (/purchase/items/{id} постранично, затем /purchase/view-item/{id} на каждую позицию)
    идентичны management/commands/export_goszakupki_plan.py — та команда уже проверена на
    реальных данных (её запускает пользователь с машины, у которой есть доступ к api.goszakupki.by,
    т.к. из этой среды разработки прямой доступ недоступен).

    В отличие от export_goszakupki_plan.py, не делает задержку между запросами деталей
    (там это нужно для разовой офлайн-выгрузки тысяч позиций с паузами; здесь — синхронный
    HTTP-вызов внутри одного запроса view, для которого любая задержка складывается в время
    ответа). Если план большой, этот эндпоинт будет медленным — тот же компромисс, что и у
    прямого обращения к API раньше."""
    from api.api import GoszakupkiAPI

    client = GoszakupkiAPI()
    plan, _headers = client.get_data(f'/purchase/{purchase_id}')
    if str(plan.get('is_draft')) in {'1', 'True', 'true'}:
        raise ValidationError('Для синхронизации выберите опубликованный план ЭТП.')
    logger.info("Синхронизация плана %s: начинаем постраничный обход /purchase/items/%s", purchase_id, purchase_id)

    item_refs = []
    page = 1
    while True:
        data, headers = client.get_data(f'/purchase/items/{purchase_id}', params={'page': page})
        if not data:
            break
        item_refs.extend(data)

        try:
            page_count = int(headers.get('X-Pagination-Page-Count', page))
        except (TypeError, ValueError):
            page_count = page

        if limit and len(item_refs) >= limit:
            item_refs = item_refs[:limit]
            break
        if page >= page_count:
            break
        page += 1

    logger.info("Синхронизация плана %s: %s позиций в списке, запрашиваем детали каждой", purchase_id, len(item_refs))
    result = []
    for ref in item_refs:
        item_id = ref.get('id')
        if not item_id:
            continue
        detail, _headers = client.get_data(f'/purchase/view-item/{item_id}')
        result.append(detail)
    logger.info("Синхронизация плана %s: детали получены на %s позиций", purchase_id, len(result))
    return result


def _sync_budget_costs(plan_item, incoming):
    keys = ('year', 'budget_code', 'functional_code', 'economic_code', 'program_code')
    active = list(plan_item.budget_costs.filter(status=PlanItemStatus.ACTIVE).order_by('pk'))
    available = {row.pk: row for row in active}
    matches = {}
    for index, values in enumerate(incoming):
        candidates = [
            row for row in available.values()
            if all(getattr(row, key) == values.get(key) for key in keys)
        ]
        if len(candidates) > 1:
            raise ValidationError(f'{plan_item.num}: найдено несколько действующих версий строки финансирования.')
        if candidates:
            matches[index] = available.pop(candidates[0].pk)

    pending = {index: values for index, values in enumerate(incoming) if index not in matches}
    for index, values in list(pending.items()):
        group = (values.get('year'), values.get('budget_code'))
        candidates = [row for row in available.values() if (row.year, row.budget_code) == group]
        siblings = sum((row.get('year'), row.get('budget_code')) == group for row in pending.values())
        if len(candidates) == 1 and siblings == 1:
            matches[index] = available.pop(candidates[0].pk)
            del pending[index]
        elif candidates:
            raise ValidationError(f'{plan_item.num}: не удалось сопоставить строки финансирования за {group[0]} год.')

    if len(active) == len(incoming) == 1 and pending and available:
        index, _ = pending.popitem()
        _, matches[index] = available.popitem()

    updated = sum(apply_portal_update(row, incoming[index]) for index, row in matches.items())
    for values in pending.values():
        BudgetCosts.objects.create(plan_item=plan_item, status=PlanItemStatus.ACTIVE, **values)
    return len(pending), updated


def sync_plan_items_from_data(purchase_master, result_data, log=None):
    """
    Идемпотентно создаёт/обновляет PlanItem+PlanItemDetail+BudgetCosts из result_data,
    привязывая их к purchase_master (строка Purchases для конкретного года/плана).
    Позиции, которые раньше были активны в БД для этого purchase_master, но пропали
    из result_data (сняты/исключены на портале), переводятся в is_active=False + ARCHIVE.

    log: необязательная функция для построчного прогресса (например, self.stdout.write).
    Возвращает словарь со статистикой.
    """
    log = log or (lambda *a, **kw: None)
    total = len(result_data)
    stats = {
        'total': total, 'imported': 0, 'updated': 0, 'skipped': 0,
        'budget_imported': 0, 'budget_updated': 0, 'archived': 0,
    }

    with transaction.atomic():
        type(purchase_master).objects.select_for_update().get(pk=purchase_master.pk)
        for numer, raw_item in enumerate(result_data, start=1):
            external_item = dict(raw_item)  # не мутируем данные вызывающего кода
            purchases_item_id = external_item.get('id')
            num = external_item.get('num')

            if not purchases_item_id or not num:
                stats['skipped'] += 1
                continue

            local_plan_item = PlanItem.objects.select_for_update().filter(num=num, is_public=True).first()
            is_new = local_plan_item is None
            changed = False
            if is_new:
                local_plan_item = PlanItem.objects.create(
                    plan_purchase=purchase_master, num=num, is_public=True, is_active=True,
                )
                stats['imported'] += 1
            elif not local_plan_item.is_active:
                local_plan_item.is_active = True
                local_plan_item.save(update_fields=['is_active', 'updated_at'])
                changed = True

            external_item['purchases_item_id'] = purchases_item_id
            plan_item_serializer = PlanItemDetailImportSerializer(data=external_item)
            if not plan_item_serializer.is_valid():
                logger.error(
                    "Синхронизация: PlanItemDetail не прошёл валидацию, num=%s purchases_item_id=%s "
                    "errors=%s raw_item=%s",
                    num, purchases_item_id, plan_item_serializer.errors, external_item,
                )
                plan_item_serializer.is_valid(raise_exception=True)
            detail_data = dict(plan_item_serializer.validated_data)
            for key in ('plan_item', 'status'):
                detail_data.pop(key, None)
            active_details = list(local_plan_item.details.filter(status=PlanItemStatus.ACTIVE)[:2])
            if len(active_details) > 1:
                raise ValidationError(f'{num}: найдено несколько действующих версий позиции плана.')
            if active_details:
                changed = apply_portal_update(active_details[0], detail_data) or changed
            else:
                PlanItemDetail.objects.create(
                    plan_item=local_plan_item, status=PlanItemStatus.ACTIVE, **detail_data,
                )
                changed = True

            budget_costs_data = external_item.get('budget_costs') or []
            if budget_costs_data:
                bc_serializer = BudgetCostsImportSerializer(data=[
                    {'purchases_items_id': purchases_item_id, **row} for row in budget_costs_data
                ], many=True)
                if not bc_serializer.is_valid():
                    logger.error(
                        "Синхронизация: BudgetCosts не прошёл валидацию, num=%s purchases_item_id=%s "
                        "errors=%s budget_costs_data=%s",
                        num, purchases_item_id, bc_serializer.errors, budget_costs_data,
                    )
                    bc_serializer.is_valid(raise_exception=True)
                allowed_fields = {
                    'purchases_items_id', 'cost', 'functional_code', 'functional_class',
                    'department_code', 'economic_code', 'economic_class', 'program_code',
                    'program_class', 'budget_code', 'budget_code_name', 'unk', 'tk_id', 'year',
                }
                financing = [
                    {key: value for key, value in row.items() if key in allowed_fields}
                    for row in bc_serializer.validated_data
                ]
                imported, updated = _sync_budget_costs(local_plan_item, financing)
                stats['budget_imported'] += imported
                stats['budget_updated'] += updated
                changed = changed or bool(imported or updated)

            if changed and not is_new:
                stats['updated'] += 1

            if numer % 100 == 0 or numer == total:
                log(f'  [{numer}/{total}] обработано (создано {stats["imported"]}, обновлено {stats["updated"]})')

        # --- архивирование позиций, пропавших с портала ---
        external_nums_on_site = {item.get('num') for item in result_data if item.get('num')}
        local_active_plans_qs = PlanItem.objects.filter(
            plan_purchase=purchase_master, is_active=True, is_public=True, num__isnull=False,
        ).values_list('id', 'num')

        items_to_extinguish = [pid for pid, pnum in local_active_plans_qs if pnum not in external_nums_on_site]

        if items_to_extinguish:
            PlanItem.objects.filter(id__in=items_to_extinguish).update(is_active=False)
            PlanItemDetail.objects.filter(
                plan_item_id__in=items_to_extinguish, status=PlanItemStatus.ACTIVE,
            ).update(status=PlanItemStatus.ARCHIVE)
            BudgetCosts.objects.filter(
                plan_item_id__in=items_to_extinguish, status=PlanItemStatus.ACTIVE,
            ).update(status=PlanItemStatus.ARCHIVE)
            stats['archived'] = len(items_to_extinguish)
            log(f'  Заархивировано (пропали с портала): {len(items_to_extinguish)}')

    return stats
