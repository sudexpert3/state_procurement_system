from decimal import Decimal

from django.db import transaction
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied

from procurement.access import department_positions, department_shares, related_contracts, restricted_profile
from core.choices import PlanItemStatus
from ..models import Contract, ContractItem, PlanItem
from procurement.serializers.procurementMethodDetail import ProcurementMethodDetailSerializer
from procurement.serializers.supplier import SupplierSerializer
from procurement.serializers.treasuryPayment import TreasuryPaymentSerializer
from procurement.serializers.department import DepartmentSerializer
from procurement.serializers.externalEconomicCode import ExternalEconomicCodeSerializer
from procurement.serializers.functionalCode import FunctionalCodeSerializer
from procurement.serializers.internalEconomicClassifier import InternalEconomicClassifierSerializer
from procurement.services.contract_specification import preserve_quarterly_finance


class ContractItemSerializer(serializers.ModelSerializer):
    """Спецификация договора (Детализация списания лимитов подразделений)"""
    # Запрос фронтенда (2026-11-18): подразделение и коды ЭКР — чтобы показывать их в общем
    # реестре /contracts без доп. запросов на клиенте (та же техника, что и
    # TreasuryPaymentSerializer.departments_detail — вложенный сериализатор поверх уже
    # имеющейся связи). В отличие от TreasuryPayment.departments — здесь это не отдельное
    # поле, а резолв через plan_share (department всегда есть, коды ЭКР могут быть не
    # проставлены — nullable FK на BudgetCosts, тогда вернётся null).
    department_detail = DepartmentSerializer(source='plan_share.department', read_only=True)
    economic_class_detail = ExternalEconomicCodeSerializer(source='plan_share.budget_cost.economic_class', read_only=True)
    # Добавлено (2026-11-27): symметрично economic_class_detail — без него фронтенд не может
    # определить, к какому параграфу (functional_class) относится строка спецификации, и не
    # может корректно пересчитать сумму под фильтром "Договоры" по параграфу (см. то же, уже
    # решённое, по статье ЭКР ниже — ContractFilter.functional_class в views/contract.py уже
    # фильтрует по этому пути, но до этой правки сериализатор не отдавал сам код/описание).
    functional_class_detail = FunctionalCodeSerializer(source='plan_share.budget_cost.functional_class', read_only=True)
    internal_economic_class_detail = InternalEconomicClassifierSerializer(
        source='plan_share.budget_cost.internal_economic_class', read_only=True,
    )
    # Добавлено (2026-11-27): без этого фронтенд не может отличить строку, чья классификация
    # (PlanShare/BudgetCosts) ещё ACTIVE, от строки, чья BudgetCosts уже заменена новой версией
    # (ARCHIVE — при перераспределении/калибровке лимитов, сам ContractItem при этом не меняется
    # и продолжает указывать на старую запись). Реальный кейс на проде: договор "10-26/ОБ1198" —
    # 24 ACTIVE строки + 1 ARCHIVE (см. CurrentStatus.md, разбор статьи 1.10.10.99) — фронтовая
    # сумма "Договоров" при фильтре по статье считала ARCHIVE-строку наравне с ACTIVE, хотя
    # general_money_report.py (и сам ContractFilter — см. combined_relation_extra_kwargs в
    # views/contract.py) её не учитывает. Один булев флаг вместо двух строк status — фронту
    # нужно только "учитывать эту строку в сумме или нет", а не сами значения статусов.
    is_active_budget_line = serializers.SerializerMethodField()
    plan_item = serializers.IntegerField(
        source='plan_share.budget_cost.plan_item_id', read_only=True, allow_null=True,
    )
    plan_item_number = serializers.CharField(
        source='plan_share.budget_cost.plan_item.num', read_only=True, allow_null=True,
    )
    plan_purchase = serializers.IntegerField(
        source='plan_share.budget_cost.plan_item.plan_purchase_id', read_only=True,
    )
    plan_year = serializers.IntegerField(
        source='plan_share.budget_cost.plan_item.plan_purchase.year', read_only=True,
    )

    class Meta:
        model = ContractItem
        fields = [
            'id', 'contract', 'title', 'year', 'plan_share', 'plan_item',
            'plan_item_number', 'plan_purchase', 'plan_year', 'contract_amount',
            'contract_cost',
            'department_detail', 'economic_class_detail', 'functional_class_detail',
            'internal_economic_class_detail', 'is_active_budget_line',
        ]

    def get_is_active_budget_line(self, obj) -> bool:
        return (
            obj.plan_share.status == PlanItemStatus.ACTIVE
            and obj.plan_share.budget_cost.status == PlanItemStatus.ACTIVE
        )


class ContractSpecificationLineSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(min_value=1, required=False)

    class Meta:
        model = ContractItem
        fields = ['id', 'plan_share', 'title', 'contract_amount', 'contract_cost']
        extra_kwargs = {'plan_share': {'required': True}}

    def validate(self, attrs):
        required_fields = {'plan_share', 'contract_amount', 'contract_cost'}
        if required_fields - attrs.keys():
            raise serializers.ValidationError('Укажите долю финансирования, количество и сумму.')
        return attrs


class ContractPlanItemDetailSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    num = serializers.CharField(allow_null=True)
    title = serializers.CharField(allow_null=True)
    plan_purchase = serializers.IntegerField()


class ContractSerializer(serializers.ModelSerializer):
    """Единый зарегистрированный договор ГКСЭ (Шапка + Аналитика)"""
    # Вложенное отображение объектов для удобства фронтенда в двухпанельном интерфейсе
    supplier_detail = SupplierSerializer(source='supplier', read_only=True)
    procurement_method_detail_info = ProcurementMethodDetailSerializer(source='procurement_method_detail',
                                                                       read_only=True)
    plan_item_detail = serializers.SerializerMethodField()

    # Спецификация и платежки подтягиваются автоматически через related_name
    # (у TreasuryPayment.contract related_name='treasury_payments', а не 'payments' —
    # поэтому source указан явно)
    items = ContractItemSerializer(many=True, read_only=True)
    specification = ContractSpecificationLineSerializer(many=True, required=False, write_only=True)
    attachment_plan_item = serializers.PrimaryKeyRelatedField(
        queryset=PlanItem.objects.filter(is_active=True), required=False, write_only=True,
    )
    removed_specification_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1), required=False, write_only=True,
    )
    payments = TreasuryPaymentSerializer(source='treasury_payments', many=True, read_only=True)

    # ⚠️ КРИТИЧНО ДЛЯ АВТОТИПИЗАЦИИ: Явно указываем drf-spectacular типы динамических свойств @property
    days_remaining = serializers.IntegerField(read_only=True)
    is_urgent_warning = serializers.BooleanField(read_only=True)

    # Реальные (не прогнозные) план/факт по кварталам — см. Contract.get_quarterly_finance()
    quarterly_finance = serializers.SerializerMethodField()
    payment_totals = serializers.SerializerMethodField()

    @extend_schema_field(ContractPlanItemDetailSerializer(allow_null=True))
    def get_plan_item_detail(self, obj):
        if obj.plan_item_id is None:
            return None
        detail = (
            obj.plan_item.details.filter(status=PlanItemStatus.ACTIVE).first()
            or obj.plan_item.details.order_by('-id').first()
        )
        return {
            'id': obj.plan_item_id,
            'num': obj.plan_item.num,
            'plan_purchase': obj.plan_item.plan_purchase_id,
            'title': detail.title if detail else None,
        }

    class Meta:
        model = Contract
        fields = [
            'id', 'number', 'contract_date', 'supplier', 'supplier_detail',
            'total_cost', 'buyer', 'parent_contract', 'plan_item', 'plan_item_detail', 'received_date',
            'is_registered_in_treasury', 'payment_terms', 'planned_delivery_date',
            'notice', 'fixed_assets_plan_item', 'procurement_method_detail',
            'procurement_method_detail_info', 'construction_type', 'created_at',
            'items', 'specification', 'attachment_plan_item', 'removed_specification_ids', 'payments',
            'days_remaining', 'is_urgent_warning',
            'quarterly_finance',
            'payment_totals',
        ]

    def validate_parent_contract(self, parent):
        if parent is not None and self.instance is not None and parent.pk == self.instance.pk:
            raise serializers.ValidationError(
                "Дополнительное соглашение не может ссылаться на себя.",
            )
        return parent

    def _save_specification(self, contract, lines, removed_ids, manual_cost, attachment=None):
        existing = {
            item.pk: item for item in contract.items.select_related('plan_share__budget_cost')
        }
        if attachment and (
            (not existing and attachment.pk == contract.plan_item_id)
            or any(
                item.plan_share.budget_cost.plan_item_id == attachment.pk
                for item in existing.values()
            )
        ):
            raise serializers.ValidationError({
                'specification': 'Договор уже привязан к этой позиции плана.',
            })
        updates = [line['id'] for line in lines if 'id' in line]
        removed = set(removed_ids)
        if (
            set(updates + removed_ids) - existing.keys()
            or len(set(updates)) != len(updates)
            or set(updates) & removed
        ):
            raise serializers.ValidationError({
                'specification': 'Обновите карточку. Некоторые строки изменились или отсутствуют.',
            })

        detached = removed.copy()
        for line in lines:
            current = existing.get(line.get('id'))
            share = line['plan_share']
            budget = share.budget_cost
            if (
                (current is None or share.pk != current.plan_share_id)
                and (
                    share.status != PlanItemStatus.ACTIVE
                    or budget.status != PlanItemStatus.ACTIVE
                    or not budget.plan_item.is_active
                    or (attachment and budget.plan_item_id != attachment.pk)
                )
            ):
                raise serializers.ValidationError({
                    'specification': 'Выберите действующую долю финансирования по пункту плана.',
                })
            if line['contract_amount'] < 0 and (
                current is None or current.contract_amount != line['contract_amount']
            ):
                raise serializers.ValidationError({'specification': 'Количество не может быть отрицательным.'})
            if line['contract_cost'] < Decimal('0.01') and (
                current is None or current.contract_cost != line['contract_cost']
            ):
                raise serializers.ValidationError({'specification': 'Сумма строки должна быть больше нуля.'})
            if current and share.pk != current.plan_share_id:
                previous = current.plan_share.budget_cost
                if (
                    (current.year, previous.economic_class_id, previous.internal_economic_class_id)
                    != (budget.year, budget.economic_class_id, budget.internal_economic_class_id)
                ):
                    detached.add(current.pk)

        old_cost = sum(item.contract_cost for item in existing.values())
        replaced = removed | set(updates)
        new_cost = (
            old_cost - sum(existing[pk].contract_cost for pk in replaced)
            + sum(line['contract_cost'] for line in lines)
        )
        has_specification = bool(existing.keys() - replaced or lines)
        if has_specification:
            contract.total_cost = self.fields['total_cost'].run_validation(new_cost)
        elif manual_cost is None:
            raise serializers.ValidationError({'total_cost': 'Укажите общую сумму договора.'})
        else:
            contract.total_cost = manual_cost

        if detached:
            preserve_quarterly_finance(contract, detached)
        if removed:
            contract.items.filter(pk__in=removed).delete()
        for line in lines:
            line_id = line.pop('id', None)
            share = line['plan_share']
            if line_id is None:
                if 'title' not in line:
                    detail = share.budget_cost.plan_item.details.filter(
                        status=PlanItemStatus.ACTIVE,
                    ).first()
                    if detail:
                        line['title'] = detail.title[:2048]
                ContractItem.objects.create(contract=contract, year=share.budget_cost.year, **line)
            else:
                item = existing[line_id]
                if share.pk != item.plan_share_id:
                    item.year = share.budget_cost.year
                for field, value in line.items():
                    setattr(item, field, value)
                item.save()
        contract.save(update_fields=['total_cost'])

    @transaction.atomic
    def create(self, validated_data):
        lines = validated_data.pop('specification', [])
        removed = validated_data.pop('removed_specification_ids', [])
        request = self.context.get('request')
        profile = restricted_profile(request.user) if request else None
        if profile is not None:
            positions = department_positions(profile.department_id)
            plan = validated_data.get('plan_item')
            shares = [line['plan_share'].pk for line in lines]
            parent = validated_data.get('parent_contract')
            allowed_shares = department_shares(profile.department_id).filter(pk__in=shares)
            if (
                (not plan and not shares)
                or (plan and not positions.filter(pk=plan.pk).exists())
                or set(shares) != set(allowed_shares.values_list('pk', flat=True))
                or (parent and not related_contracts(positions.values('pk')).filter(pk=parent.pk).exists())
            ):
                raise PermissionDenied('Создать договор можно по действующей позиции и долям своего подразделения.')
        if 'attachment_plan_item' in validated_data:
            raise serializers.ValidationError({
                'specification': 'Для привязки выберите существующий договор.',
            })
        manual_cost = validated_data.pop('total_cost', None)
        if not lines and manual_cost is None:
            raise serializers.ValidationError({'total_cost': 'Укажите общую сумму договора.'})
        validated_data['total_cost'] = Decimal('0.00') if lines else manual_cost
        contract = super().create(validated_data)
        if lines or removed:
            self._save_specification(contract, lines, removed, manual_cost)
        return contract

    @transaction.atomic
    def update(self, instance, validated_data):
        recalculate = any(field in validated_data for field in (
            'specification', 'removed_specification_ids', 'total_cost',
        ))
        lines = validated_data.pop('specification', [])
        removed = validated_data.pop('removed_specification_ids', [])
        attachment = validated_data.pop('attachment_plan_item', None)
        if attachment and (
            validated_data or removed or not lines or any('id' in line for line in lines)
        ):
            raise serializers.ValidationError({
                'specification': 'Для привязки добавьте новые строки спецификации по выбранному пункту.',
            })
        instance = Contract.objects.select_for_update().get(pk=instance.pk)
        manual_cost = validated_data.pop('total_cost', None)
        contract = instance if attachment else super().update(instance, validated_data)
        if recalculate:
            if not removed and manual_cost is None:
                manual_cost = contract.total_cost
            self._save_specification(contract, lines, removed, manual_cost, attachment)
        return contract

    def get_quarterly_finance(self, obj) -> list:
        return obj.get_quarterly_finance()

    def get_payment_totals(self, obj) -> dict:
        totals = {}
        for payment in obj.treasury_payments.all():
            sign = -1 if payment.kind_id and payment.kind.is_refund else 1
            totals[payment.payment_year] = totals.get(payment.payment_year, Decimal('0')) + sign * payment.amount
        paid = sum(totals.values(), Decimal('0'))
        years = {item.year for item in obj.items.all()}
        remaining_by_year = {}
        for item in obj.items.all():
            remaining_by_year[item.year] = remaining_by_year.get(item.year, Decimal('0')) + item.contract_cost
        for year, amount in totals.items():
            if year in remaining_by_year:
                remaining_by_year[year] -= amount
        allocated_cost = sum(remaining_by_year.values(), Decimal('0'))
        unallocated_cost = obj.total_cost - allocated_cost
        if unallocated_cost:
            year = max(remaining_by_year, default=(obj.contract_date.year if obj.contract_date else obj.planned_delivery_date.year))
            remaining_by_year[year] = remaining_by_year.get(year, Decimal('0')) + unallocated_cost
        for year, amount in totals.items():
            if year not in remaining_by_year:
                remaining_by_year[year] = -amount
        return {
            'paid': str(paid),
            'remaining': str(obj.total_cost - paid),
            'paid_by_year': {str(year): str(amount) for year, amount in sorted(totals.items())},
            'remaining_by_year': {str(year): str(amount) for year, amount in sorted(remaining_by_year.items())},
            'is_multi_year': len(years) > 1,
        }


class ContractWriteSerializer(ContractSerializer):
    class Meta(ContractSerializer.Meta):
        extra_kwargs = {'total_cost': {'required': False}}
