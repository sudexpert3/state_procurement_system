# -*- coding: utf-8 -*-
"""Сид трёх кастомных категорий из ТЗ пользователя (2026-11-27, страница «Распределение
лимитов»): «ПО», «Реагенты», «Прочие» — привязка к внутренним кодам ЭКР. Коды, которых нет
в InternalEconomicClassifier на конкретной БД (справочники могут отличаться между
окружениями), пропускаются с предупреждением в лог миграции, а не валят миграцию."""
from django.db import migrations

CATEGORIES = {
    'ПО': ['1101008172', '1101008173'],
    'Реагенты': ['1101008160', '1101008161', '1101008162', '1101008163', '1101008164'],
    'Прочие': [
        '1101008135', '1101008136', '1101008137', '1101008138', '1101008139', '1101008140',
        '1101008141', '1101008142', '1101008143', '1101008146', '1101008165', '1101008166',
        '1101008167', '1101008168', '1101008170', '1101008175', '1101008178', '1101008181',
        '1101008182', '1101008184',
    ],
}


def seed_categories(apps, schema_editor):
    CustomCategory = apps.get_model('procurement', 'CustomCategory')
    InternalEconomicClassifier = apps.get_model('procurement', 'InternalEconomicClassifier')

    for name, codes in CATEGORIES.items():
        category, _ = CustomCategory.objects.get_or_create(name=name)
        found = list(InternalEconomicClassifier.objects.filter(code__in=codes))
        missing = set(codes) - {c.code for c in found}
        if missing:
            print(f'[0052_seed_custom_categories] Категория "{name}": коды не найдены в '
                  f'InternalEconomicClassifier на этой БД, пропущены: {sorted(missing)}')
        category.internal_codes.set(found)


def unseed_categories(apps, schema_editor):
    CustomCategory = apps.get_model('procurement', 'CustomCategory')
    CustomCategory.objects.filter(name__in=CATEGORIES.keys()).delete()


class Migration(migrations.Migration):
    dependencies = [
        ('procurement', '0051_custom_category'),
    ]
    operations = [
        migrations.RunPython(seed_categories, unseed_categories),
    ]
