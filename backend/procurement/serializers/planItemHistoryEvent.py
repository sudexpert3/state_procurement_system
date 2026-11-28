from rest_framework import serializers

from procurement.models import PlanItemHistoryEvent, PlanItemHistoryEventType


class PlanItemHistoryEventTypeSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlanItemHistoryEventType
        fields = ['id', 'name', 'order', 'is_active']


class PlanItemHistoryEventSerializer(serializers.ModelSerializer):
    event_type_detail = PlanItemHistoryEventTypeSerializer(source='event_type', read_only=True)

    class Meta:
        model = PlanItemHistoryEvent
        fields = ['id', 'plan_item', 'event_type', 'event_type_detail', 'occurred_at', 'created_at']
        read_only_fields = ['created_at']
