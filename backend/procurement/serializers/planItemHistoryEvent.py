from rest_framework import serializers

from procurement.models import PlanItemHistoryEvent, PlanItemHistoryEventType


class PlanItemHistoryEventTypeSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlanItemHistoryEventType
        fields = ['id', 'name', 'order', 'is_active']


class PlanItemHistoryEventSerializer(serializers.ModelSerializer):
    event_type_detail = PlanItemHistoryEventTypeSerializer(source='event_type', read_only=True)
    user_detail = serializers.SerializerMethodField()

    def get_user_detail(self, obj):
        if not obj.user_id:
            return None
        return {'username': obj.user.get_full_name() or obj.user.username}

    def create(self, validated_data):
        request = self.context.get('request')
        if request and getattr(request.user, 'is_authenticated', False):
            validated_data['user'] = request.user
        return super().create(validated_data)

    class Meta:
        model = PlanItemHistoryEvent
        fields = ['id', 'plan_item', 'event_type', 'event_type_detail', 'occurred_at', 'created_at', 'note', 'user_detail']
        read_only_fields = ['created_at']
