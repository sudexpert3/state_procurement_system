import copy

from django.core.exceptions import ValidationError as DjangoValidationError
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from procurement.models import ContractQuarterlyFinance
from procurement.models.treasuryPayment import get_contract_quarter_actual
from procurement.services.contract_payment_codes import contract_quarter_actual_by_codes
from .externalEconomicCode import ExternalEconomicCodeSerializer
from .internalEconomicClassifier import InternalEconomicClassifierSerializer


class ContractQuarterlyFinanceSerializer(serializers.ModelSerializer):
    """Квартальный план/факт договора (Этап 4.3) — специалист вручную корректирует
    planned_cost, а actual_cost пересчитывается по платёжкам."""

    # Запрос фронтенда (правка 2026-11-17, CurrentStatus.md): столбец «Остаток» на табе
    # «Договоры» → «Квартальный план/факт», вычисляемый на бэкенде (не на клиенте) —
    # read-only, пересчитывается сам при каждом чтении, в т.ч. сразу после PATCH
    # planned_cost (не хранится отдельным полем, расхождения с БД исключены).
    remainder_cost = serializers.SerializerMethodField()
    economic_class_detail = ExternalEconomicCodeSerializer(source='economic_class', read_only=True)
    internal_economic_class_detail = InternalEconomicClassifierSerializer(
        source='internal_economic_class', read_only=True,
    )

    class Meta:
        model = ContractQuarterlyFinance
        fields = [
            'id', 'contract', 'contract_item', 'economic_class', 'internal_economic_class',
            'economic_class_detail', 'internal_economic_class_detail',
            'quarter', 'year', 'planned_cost', 'actual_cost', 'remainder_cost',
        ]
        read_only_fields = ['actual_cost']

    def validate_planned_cost(self, value):
        if value < 0:
            raise serializers.ValidationError('Плановая сумма не может быть отрицательной.')
        return value

    @extend_schema_field(serializers.DecimalField(max_digits=15, decimal_places=2))
    def get_remainder_cost(self, obj):
        return obj.planned_cost - self._actual_cost(obj)

    def _actual_cost(self, obj):
        codes = (obj.economic_class_id, obj.internal_economic_class_id)
        if not any(codes):
            return obj.actual_cost
        cache = self.context.setdefault('quarter_actual_by_codes', {})
        key = (obj.contract_id, obj.year)
        if key not in cache:
            cache[key] = contract_quarter_actual_by_codes(obj.contract, obj.year)
        return cache[key][obj.quarter, *codes]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['actual_cost'] = self.fields['actual_cost'].to_representation(self._actual_cost(instance))
        return data

    def update(self, instance, validated_data):
        if validated_data.keys() == {'planned_cost'}:
            instance.planned_cost = validated_data['planned_cost']
            instance.save(update_fields=['planned_cost'])
            return instance
        return super().update(instance, validated_data)

    def validate(self, attrs):
        if 'actual_cost' in self.initial_data:
            raise serializers.ValidationError({'actual_cost': 'Факт рассчитывается по платежам.'})
        # См. TreasuryPaymentSerializer.validate() — тот же приём: прогоняем модельный
        # clean() (контроль превышения факта нарастающим итогом) заранее, чтобы вернуть
        # чистый 400, а не необработанный 500 из full_clean() внутри save().
        if self.instance:
            preview = copy.copy(self.instance)
        else:
            preview = ContractQuarterlyFinance()
        for field, value in attrs.items():
            setattr(preview, field, value)
        if self.instance is not None and attrs.keys() <= {'planned_cost'}:
            return attrs
        if preview.contract_item_id and preview.contract_item.contract_id != preview.contract_id:
            raise serializers.ValidationError({'contract_item': 'Строка относится к другому договору.'})
        has_codes = preview.economic_class_id or preview.internal_economic_class_id
        if preview.contract_item_id and has_codes:
            raise serializers.ValidationError('Коды строки спецификации определяются её финансированием.')
        if self.instance is None and not preview.contract_item_id and not has_codes:
            if ContractQuarterlyFinance.objects.filter(
                contract_id=preview.contract_id,
                year=preview.year,
                quarter=preview.quarter,
                contract_item__isnull=False,
            ).exists():
                raise serializers.ValidationError('На этот квартал уже есть план по строкам договора.')
            preview.actual_cost = get_contract_quarter_actual(
                preview.contract_id, preview.quarter, preview.year,
            )
            attrs['actual_cost'] = preview.actual_cost
        try:
            preview.clean()
            preview.validate_constraints()
        except DjangoValidationError as e:
            raise serializers.ValidationError(e.message_dict if hasattr(e, 'message_dict') else e.messages)
        return attrs
