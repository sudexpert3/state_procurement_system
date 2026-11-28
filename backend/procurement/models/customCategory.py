from django.db import models

from .internalEconomicClassifier import InternalEconomicClassifier


class CustomCategory(models.Model):
    """Пользовательская категория-группировка внутренних кодов ЭКР (решение пользователя,
    2026-11-27, страница «Распределение лимитов») — не связана с естественной иерархией
    InternalEconomicClassifier (та — родитель/потомок по коду), эта группировка произвольная
    и задаётся финансистом вручную (пример из ТЗ: категория «ПО», «Реагенты», «Прочие» — коды
    из разных подгрупп одного родителя 1101008, но может быть и из разных родителей).

    M2M на стороне категории (не FK на InternalEconomicClassifier) — один код ТЕОРЕТИЧЕСКИ
    может попасть в несколько категорий без миграции модели; на момент создания категории
    из ТЗ не пересекаются, но так безопаснее на будущее."""
    name = models.CharField("Название категории", max_length=255, unique=True)
    internal_codes = models.ManyToManyField(
        InternalEconomicClassifier, related_name='custom_categories', blank=True,
        verbose_name="Внутренние коды ЭКР",
    )
    is_active = models.BooleanField("Действующая категория", default=True)

    class Meta:
        verbose_name = "Кастомная категория внутренних кодов ЭКР"
        verbose_name_plural = "Справочник кастомных категорий внутренних кодов ЭКР"
        ordering = ['name']

    def __str__(self):
        return self.name
