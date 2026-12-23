import copy

from django.core.exceptions import ValidationError as DjangoValidationError
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from procurement.models import TreasuryPayment
from procurement.models.treasuryPayment import KindOfPayment
from procurement.serializers.department import DepartmentSerializer
from procurement.serializers.internalEconomicClassifier import InternalEconomicClassifierSerializer
from procurement.serializers.externalEconomicCode import ExternalEconomicCodeSerializer
from procurement.serializers.functionalCode import FunctionalCodeSerializer
from procurement.serializers.programCode import ProgramCodeSerializer
from core.choices import PlanItemStatus
from procurement.services.contract_payment_codes import (
    contract_funding_code_pairs, matching_payment_codes,
)


class KindOfPaymentSerializer(serializers.ModelSerializer):
    """Справочник видов платежей (обычный / возврат-восстановление кассового расхода)"""

    class Meta:
        model = KindOfPayment
        fields = ['id', 'name', 'is_refund']


class TreasuryPaymentSerializer(serializers.ModelSerializer):
    """Сериализатор платежных поручений (фактические кассовые оплаты).

    Поддерживает два сценария (Этап 4.1):
    - оплата по договору (contract заполнен) — списывается с конкретной строки договора;
    - "свободная" платёжка без договора (contract пуст) — относится на статью расходов
      (functional_class/economic_class/internal_economic_class) и подразделения (departments)
      напрямую, без привязки к позиции плана.
    """
    # Вложенные представления для удобства фронтенда — только для чтения, пишем через *_id поля
    kind_detail = KindOfPaymentSerializer(source='kind', read_only=True)
    departments_detail = serializers.SerializerMethodField()
    internal_economic_class_detail = InternalEconomicClassifierSerializer(source='internal_economic_class',
                                                                           read_only=True)
    economic_class_detail = ExternalEconomicCodeSerializer(source='economic_class', read_only=True)
    functional_class_detail = FunctionalCodeSerializer(source='functional_class', read_only=True)
    program_class_detail = ProgramCodeSerializer(source='program_class', read_only=True)

    # Квартал вычисляется автоматически из payment_date в TreasuryPayment.save() — только чтение
    quarter = serializers.CharField(read_only=True)
    procurement_title = serializers.SerializerMethodField()
    plan_item_id = serializers.SerializerMethodField()
    plan_item_num = serializers.SerializerMethodField()

    class Meta:
        model = TreasuryPayment
        fields = [
            'id', 'contract', 'plan_item', 'quarter', 'payment_number', 'payment_year', 'payment_date',
            'save_date', 'created_at', 'changed_at', 'amount', 'kind', 'kind_detail', 'notice',
            'procurement_title', 'plan_item_id', 'plan_item_num',
            'internal_economic_class', 'internal_economic_class_detail',
            'economic_class', 'economic_class_detail',
            'functional_class', 'functional_class_detail',
            'program_class', 'program_class_detail',
            'departments', 'departments_detail',
        ]

    def _get_plan_item(self, obj):
        first_contract_item = self._get_contract_item(obj)
        return (
            first_contract_item.plan_share.budget_cost.plan_item
            if first_contract_item
            else obj.contract.plan_item if obj.contract_id else obj.plan_item
        )

    def _get_contract_item(self, obj):
        if not obj.contract_id:
            return None
        contract_items = obj.contract.items.all()
        return next(
            (
                item
                for item in contract_items
                if item.year == obj.payment_year
                and item.plan_share.budget_cost.plan_item_id
            ),
            next(iter(contract_items), None),
        )

    @extend_schema_field(DepartmentSerializer(many=True))
    def get_departments_detail(self, obj):
        if not obj.contract_id:
            return DepartmentSerializer(obj.departments.all(), many=True).data

        departments_by_id = {}
        for item in obj.contract.items.all():
            department = item.plan_share.department
            departments_by_id[department.pk] = department
        return DepartmentSerializer(
            list(departments_by_id.values()),
            many=True,
        ).data

    def get_procurement_title(self, obj):
        contract_item = self._get_contract_item(obj)
        if contract_item and contract_item.title:
            return contract_item.title
        plan_item = self._get_plan_item(obj)
        if plan_item is None:
            return None
        detail = (
            plan_item.details.filter(status=PlanItemStatus.ACTIVE).first()
            or plan_item.details.order_by('-id').first()
        )
        return detail.title if detail else None

    def get_plan_item_id(self, obj):
        plan_item = self._get_plan_item(obj)
        return plan_item.pk if plan_item else None

    def get_plan_item_num(self, obj):
        plan_item = self._get_plan_item(obj)
        return plan_item.num if plan_item else None

    def validate(self, attrs):
        # Прогоняем те же бизнес-проверки, что и модельный clean() внутри save() (сумма > 0,
        # контроль казначейского перерасхода по договору) — ДО сохранения, чтобы вернуть
        # чистый 400 с понятным текстом, а не необработанный 500 (DRF не перехватывает
        # django.core.exceptions.ValidationError из save()). Собираем предварительный объект
        # как копию текущего инстанса (для PATCH) с наложенными изменёнными полями —
        # departments (M2M) в clean() не участвует, поэтому не переносим.
        if self.instance:
            preview = copy.copy(self.instance)
        else:
            preview = TreasuryPayment()
        for field, value in attrs.items():
            if field != 'departments':
                setattr(preview, field, value)
        if preview.contract_id:
            if preview.plan_item_id:
                raise serializers.ValidationError({
                    'plan_item': 'Для платежа по договору позиция определяется по договору.',
                })
            self._resolve_contract_codes(preview, attrs)
        try:
            preview.clean()
        except DjangoValidationError as e:
            raise serializers.ValidationError(e.message_dict if hasattr(e, 'message_dict') else e.messages)
        return attrs

    def _resolve_contract_codes(self, payment, attrs):
        codes = contract_funding_code_pairs(payment.contract, payment.payment_year)
        if not codes:
            return
        matches = matching_payment_codes(
            codes, payment.economic_class_id, payment.internal_economic_class_id,
        )
        if len(matches) != 1:
            raise serializers.ValidationError({
                'economic_class': 'Выберите однозначную пару кодов ЭКР для платежа по договору.',
            })
        economic, internal = next(iter(matches))
        if payment.economic_class_id != economic:
            payment.economic_class_id = economic
            attrs['economic_class'] = payment.economic_class
        if payment.internal_economic_class_id != internal:
            payment.internal_economic_class_id = internal
            attrs['internal_economic_class'] = payment.internal_economic_class
