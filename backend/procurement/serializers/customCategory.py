from rest_framework import serializers

from procurement.models import CustomCategory
from procurement.serializers.internalEconomicClassifier import InternalEconomicClassifierSerializer


class CustomCategorySerializer(serializers.ModelSerializer):
    """CRUD справочника кастомных категорий внутренних кодов ЭКР (2026-11-27, запрос
    пользователя) — `internal_codes` пишется как список id (стандартный PrimaryKeyRelated
    для M2M), `internal_codes_detail` — вложенное отображение код+название для фронтенда."""
    internal_codes_detail = InternalEconomicClassifierSerializer(
        source='internal_codes', many=True, read_only=True,
    )

    class Meta:
        model = CustomCategory
        fields = ['id', 'name', 'is_active', 'internal_codes', 'internal_codes_detail']
