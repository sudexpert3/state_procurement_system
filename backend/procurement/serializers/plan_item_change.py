from django.core.exceptions import FieldDoesNotExist
from rest_framework import serializers

from procurement.models import BudgetCosts, PlanItemChange, PlanItemDetail
from procurement.services.plan_item_changes import related_change_display


class ChangedFieldSerializer(serializers.Serializer):
    field = serializers.CharField()
    label = serializers.CharField()
    old = serializers.JSONField(allow_null=True)
    new = serializers.JSONField(allow_null=True)
    old_display = serializers.CharField(required=False, allow_blank=True)
    new_display = serializers.CharField(required=False, allow_blank=True)


class PlanItemChangeSerializer(serializers.ModelSerializer):
    author_name = serializers.SerializerMethodField()
    changes = ChangedFieldSerializer(many=True)

    def get_author_name(self, obj) -> str | None:
        return (obj.author.get_full_name() or obj.author.get_username()) if obj.author else None

    def to_representation(self, instance):
        data = super().to_representation(instance)
        model = BudgetCosts if instance.target == PlanItemChange.Target.FINANCING else PlanItemDetail
        for change in data['changes']:
            if 'old_display' in change and 'new_display' in change:
                continue
            try:
                field = model._meta.get_field(change['field'])
            except FieldDoesNotExist:
                continue
            change.update(related_change_display(field, change['old'], change['new']))
        return data

    class Meta:
        model = PlanItemChange
        fields = (
            'id', 'target', 'target_id', 'financing_year', 'source', 'author',
            'author_name', 'created_at', 'changes',
        )
