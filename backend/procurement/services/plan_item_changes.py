from decimal import Decimal

from django.db import models
from rest_framework.exceptions import PermissionDenied, ValidationError

from core.choices import PlanItemStatus
from procurement.models import BudgetCosts, PlanItem, PlanItemChange
from procurement.permissions import has_capability


def _value(value):
    if isinstance(value, models.Model):
        return value.pk
    if isinstance(value, Decimal):
        return format(value.normalize(), 'f')
    return value


def field_value(instance, name):
    field = instance._meta.get_field(name)
    if field.many_to_many:
        return sorted(getattr(instance, name).values_list('pk', flat=True))
    value = getattr(instance, field.attname)
    if name == 'procedure_months':
        return sorted(value or [])
    return _value(value)


def updated_value(name, value):
    if name in {'procedure_months', 'beneficiary_departments'}:
        return sorted(_value(entry) for entry in (value or []))
    return _value(value)


def related_change_display(field, old, new):
    """Возвращает подписи обеих версий ссылки одним запросом."""
    if not field.is_relation:
        return {}

    def ids(value):
        if value is None:
            return []
        return value if field.many_to_many else [value]

    old_ids, new_ids = ids(old), ids(new)
    records = field.related_model._default_manager.in_bulk(set(old_ids + new_ids))

    def label(pk):
        record = records.get(pk)
        if record is None:
            return 'Запись недоступна'
        if field.name == 'beneficiary_departments':
            return record.short_name or record.full_name
        if field.name == 'buyer':
            return record.shot_name or record.full_name
        return str(record)

    return {
        'old_display': ', '.join(map(label, old_ids)),
        'new_display': ', '.join(map(label, new_ids)),
    }


def _record(instance, before, source, author=None):
    changes = []
    for name, old in before.items():
        new = field_value(instance, name)
        if old != new:
            field = instance._meta.get_field(name)
            changes.append({
                'field': name, 'label': str(field.verbose_name),
                'old': old, 'new': new,
                **related_change_display(field, old, new),
            })
    if changes:
        is_financing = isinstance(instance, BudgetCosts)
        PlanItemChange.objects.create(
            plan_item_id=instance.plan_item_id, target_id=instance.pk,
            target=(PlanItemChange.Target.FINANCING if is_financing else PlanItemChange.Target.DETAIL),
            financing_year=instance.year if is_financing else None,
            source=source, author=author, changes=changes,
        )


def apply_portal_update(instance, values):
    before = {name: field_value(instance, name) for name in values}
    changed = {
        name: value for name, value in values.items()
        if before[name] != updated_value(name, value)
    }
    if not changed:
        return False
    for name, value in changed.items():
        setattr(instance, name, value)
    instance.save(update_fields=[*changed, 'changed_at'])
    _record(instance, before, PlanItemChange.Source.PORTAL)
    return True


def update_from_api(instance, values, update, request, local_fields, further_protected_fields=()):
    """Вызывается внутри транзакции сериализатора."""
    plan_item = None
    if instance.plan_item_id:
        plan_item = PlanItem.objects.select_for_update().get(pk=instance.plan_item_id)
    instance = type(instance).objects.select_for_update().get(pk=instance.pk)
    protected = {'plan_item', 'change_request', 'status', *further_protected_fields}
    for name in protected.intersection(values):
        if field_value(instance, name) != updated_value(name, values[name]):
            raise ValidationError({name: 'Служебное поле нельзя изменить вручную.'})

    if instance.status == PlanItemStatus.DRAFT and instance.change_request_id:
        return update(instance, values)
    if instance.status != PlanItemStatus.ACTIVE or not plan_item or not plan_item.is_active:
        raise ValidationError('Редактировать можно действующую запись или черновик заявки.')
    if not has_capability('edit_plan_data')().has_permission(request, None):
        raise PermissionDenied('Редактирование доступно администратору и финансисту.')

    changed = {
        name: value for name, value in values.items()
        if name not in protected and field_value(instance, name) != updated_value(name, value)
    }
    internal = not plan_item.is_public and '-INTERNAL-' in (plan_item.num or '')
    if not internal and changed.keys() - local_fields:
        raise ValidationError('Поля ЭТП можно изменить через черновик позиции плана.')
    if not changed:
        return instance

    before = {name: field_value(instance, name) for name in changed}
    instance = update(instance, changed)
    _record(instance, before, PlanItemChange.Source.MANUAL, request.user)
    return instance
