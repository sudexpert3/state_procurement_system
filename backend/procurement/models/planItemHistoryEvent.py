from django.db import models
from django.utils import timezone

from .planItem import PlanItem


class PlanItemHistoryEventType(models.Model):
    """Справочник видов событий истории реализации пункта плана (2026-11-27, запрос
    пользователя) — кнопки на вкладке «История реализации» в карточке позиции плана.
    Оформлено справочником (не хардкод на фронте), чтобы список можно было менять без
    деплоя кода. Сидится миграцией 9 значениями из ТЗ (см. data-миграцию), порядок — по
    `order` (порядок кнопок на экране)."""
    name = models.CharField("Наименование события", max_length=255, unique=True)
    order = models.PositiveIntegerField("Порядок кнопки", default=0)
    is_active = models.BooleanField("Действующий вид события", default=True)

    class Meta:
        verbose_name = "Вид события истории реализации"
        verbose_name_plural = "Справочник видов событий истории реализации"
        ordering = ['order', 'id']

    def __str__(self):
        return self.name


class PlanItemHistoryEvent(models.Model):
    """Запись истории реализации пункта плана (2026-11-27, запрос пользователя) — таблица на
    вкладке «История реализации»: левая колонка — дата (occurred_at), правая — событие
    (event_type). Закупщик может только добавлять (создание — AllowAny, как и остальной API),
    редактировать/удалять — только финансист/админ (см. CAPABILITIES['plan_item_history_manage']
    в permissions.py, PlanItemHistoryEventViewSet.get_permissions())."""
    plan_item = models.ForeignKey(PlanItem, on_delete=models.CASCADE, related_name='history_events')
    user = models.ForeignKey('auth.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='plan_item_history_events')
    event_type = models.ForeignKey(
        PlanItemHistoryEventType, on_delete=models.PROTECT, related_name='events',
    )
    # Аналог DepartmentArticleLimit.effective_date — "дата формируется автоматически" при
    # создании (default=now), но финансист/админ могут её откорректировать (в отличие от
    # created_at/changed_at — чистый аудит, не отображается и не редактируется).
    occurred_at = models.DateTimeField("Дата события", default=timezone.now)
    note = models.TextField("Примечание", blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    changed_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Событие истории реализации пункта плана"
        verbose_name_plural = "История реализации пунктов плана"
        ordering = ['-occurred_at']

    def __str__(self):
        return f"{self.plan_item} — {self.event_type} ({self.occurred_at:%Y-%m-%d})"
