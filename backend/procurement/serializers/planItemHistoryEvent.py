from rest_framework import serializers

from procurement.models import PlanItemHistoryEvent, PlanItemHistoryEventType


class PlanItemHistoryEventTypeSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlanItemHistoryEventType
        fields = ['id', 'name', 'order', 'is_active']


class HistoryEventAuthorSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)
    username = serializers.SerializerMethodField()

    def get_username(self, user) -> str:
        return user.get_full_name() or user.username


class PlanItemHistoryEventSerializer(serializers.ModelSerializer):
    event_type_detail = PlanItemHistoryEventTypeSerializer(source='event_type', read_only=True)
    user_detail = HistoryEventAuthorSerializer(source='user', read_only=True, allow_null=True)

    def create(self, validated_data):
        request = self.context.get('request')
        if request and getattr(request.user, 'is_authenticated', False):
            validated_data['user'] = request.user
        return super().create(validated_data)

    class Meta:
        model = PlanItemHistoryEvent
        fields = ['id', 'plan_item', 'event_type', 'event_type_detail', 'occurred_at', 'created_at', 'note', 'user_detail']
        read_only_fields = ['created_at']
