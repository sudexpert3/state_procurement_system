from django.conf import settings
from django.db import models


class PlanItemChange(models.Model):
    class Target(models.TextChoices):
        DETAIL = 'detail', 'Позиция плана'
        FINANCING = 'financing', 'Финансирование'

    class Source(models.TextChoices):
        PORTAL = 'goszakupki', 'Синхронизация с ЭТП'
        MANUAL = 'manual', 'Ручное редактирование'

    plan_item = models.ForeignKey(
        'PlanItem', on_delete=models.CASCADE, related_name='data_changes',
    )
    target = models.CharField(max_length=16, choices=Target.choices)
    target_id = models.PositiveBigIntegerField()
    financing_year = models.PositiveIntegerField(null=True)
    source = models.CharField(max_length=16, choices=Source.choices)
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    changes = models.JSONField()

    class Meta:
        ordering = ['-created_at', '-pk']
        indexes = [models.Index(fields=['plan_item', '-created_at', '-id'])]
