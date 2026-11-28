# -*- coding: utf-8 -*-
"""Сид справочника видов событий «Истории реализации» (2026-11-27, запрос пользователя) — 9
кнопок в указанном порядке."""
from django.db import migrations

EVENT_TYPE_NAMES = [
    'Изучение предельной стоимости',
    'Проведение конкурса',
    'Проведение ЭА',
    'Проведение ЗЦП',
    'Проведение процедуры закупки из ОИ',
    'Подготовка договора',
    'Проведение повторной процедуры',
    'Проведение ОИ после конкурентной процедуры',
    'Завершена',
]


def seed_event_types(apps, schema_editor):
    PlanItemHistoryEventType = apps.get_model('procurement', 'PlanItemHistoryEventType')
    for order, name in enumerate(EVENT_TYPE_NAMES):
        PlanItemHistoryEventType.objects.get_or_create(name=name, defaults={'order': order})


def unseed_event_types(apps, schema_editor):
    PlanItemHistoryEventType = apps.get_model('procurement', 'PlanItemHistoryEventType')
    PlanItemHistoryEventType.objects.filter(name__in=EVENT_TYPE_NAMES).delete()


class Migration(migrations.Migration):
    dependencies = [
        ('procurement', '0053_plan_item_history_event'),
    ]
    operations = [
        migrations.RunPython(seed_event_types, unseed_event_types),
    ]
